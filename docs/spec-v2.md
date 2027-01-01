# DamdiPedia v2 — Spécification

> **Statut** : première version de la spec, issue de deux questionnaires de découverte (décembre 2026). Elle remplace `DamdiPedia_resume.json`, la spec de l'ancienne app « graphe de connaissances IT », qui ne s'applique plus.
> **Dernière mise à jour** : 2026-12-12 (ajout de l'entraînement, conception PC d'abord, rôle Prof partagé avec Gemini Notebook ; après la première maquette : thème sombre, écrans guidés, prochaine étape proposée en 6.7).

## 1. À lire d'abord

Ce document est la référence pour construire la v2 de DamdiPedia. Il s'adresse à l'IA qui code (Claude Code ou autre) et au propriétaire du projet, qui le valide.

Règles pour l'IA qui code :
- Lire les parties 2 à 5 avant d'écrire du code. En cas de conflit, les principes (partie 3) l'emportent sur tout le reste.
- Avancer étape par étape (partie 14). Ne pas construire en avance ce que prévoit une étape suivante, sauf ce que le modèle de données doit permettre dès le départ (comptes multiples, types système).
- Pour un point non couvert ici, choisir la solution la plus simple qui respecte les principes, et la consigner dans `docs/decisions.md` (date, décision, raison).
- Les mentions **À vérifier** désignent des faits externes (quotas, formats, API) à confirmer dans la documentation officielle au moment de coder.
- L'interface est en français. Le code, les noms de tables et de colonnes et les commentaires techniques sont en anglais.

## 2. Vision

DamdiPedia est **le journal de bord intelligent de tout ce que son utilisateur entreprend** : apprentissages (développement de jeux, guitare, japonais, cours), loisirs (jeux vidéo, animés), sport… À la fin d'une séance, il raconte ce qu'il a fait. L'app range, relie, suit la progression, retrouve n'importe quelle information en une question, et **l'aide à s'entraîner**.

- L'essentiel de l'apprentissage se fait ailleurs : vidéos YouTube, Duolingo, cours, Gemini Notebook… DamdiPedia le suit et, à la demande, génère des **exercices et des entraînements adaptés à chaque thème** et au niveau de l'utilisateur, à partir de sa base.
- Ce n'est ni un bloc-notes impersonnel, ni un coach qui pousse. C'est une mémoire qui sait ce que tu fais, range pour toi, répond quand tu lui demandes et t'entraîne quand tu le veux.
- Quatre piliers : la **capture de séance**, les **fiches personnalisables**, les **compétences** et l'**entraînement**.

Thèmes d'exemple, dont aucun n'est codé en dur : Unreal Engine 5 et développement de jeux, guitare folk, japonais, jeux vidéo, école d'ingénieur, animés, salle de sport.

## 3. Principes (non négociables)

| # | Principe | Ce que ça implique |
|---|---|---|
| P1 | **Tu racontes, l'app range** | Une seule zone de capture. L'IA propose où ranger, et « Ranger moi-même » reste toujours possible. |
| P2 | **Zéro pression** | Jamais de notification, de rappel, de série de jours, de badge, de classement, de compte à rebours, de rouge « en retard », ni de liste « à faire aujourd'hui ». Les objectifs sont facultatifs, datés si on veut, sans alerte. L'entraînement se lance à la demande : l'app ne programme, ne rappelle ni ne réclame jamais d'exercice. Proposer une prochaine étape n'est pas réclamer : l'app montre une seule idée à la fois, sans échéance ni compteur, qu'on peut ignorer ou remplacer (6.7). Seul élément de jeu : l'arbre (ou le chemin) de compétences. Les chiffres des tableaux de bord sont des constats, jamais des objectifs imposés. |
| P3 | **Base close** | L'IA s'appuie sur les données de l'utilisateur et cite ses sources. Pour la production pédagogique (résumés, fiches, exercices, examens blancs, corrections), elle n'utilise que la base. Pour les conseils, la connaissance générale et le web sont autorisés, toujours signalés. Détail en 8.3. |
| P4 | **Page blanche, création guidée** | Aucun thème ni modèle préinstallé. À la création d'un espace, l'IA pose des questions puis propose une structure, validée élément par élément. Plus tard, elle peut proposer des ajouts (un champ, une vue), toujours soumis à validation. |
| P5 | **Compétences au centre** | Les séances et les entraînements font progresser les compétences (preuves). Une compétence peut servir à plusieurs espaces. |
| P6 | **Brut + propre** | Le texte d'origine est toujours conservé, replié, à côté de la version réécrite par l'IA. |
| P7 | **Vite** | Capturer une séance en moins de 10 secondes. Retrouver une information en une question. Peu de clics, et des raccourcis clavier pour les actions fréquentes (Ctrl+K, capture). |
| P8 | **IA à la demande** | Aucun appel IA sans action de l'utilisateur : une capture en mode IA, un clic, une question ou un entraînement. D'éventuelles automatisations seront activées explicitement, une par une. |
| P9 | **Validation selon l'action** | Ce que l'IA applique seule ou fait valider dépend de l'opération (8.4). L'IA ne supprime jamais rien. |
| P10 | **Les données appartiennent à l'utilisateur** | Export complet à tout moment, sauvegarde quotidienne hors de la base, historique des versions de chaque fiche. |
| P11 | **Guider sans encombrer** | Chaque écran a une action principale et dit quoi faire ensuite (6.7). Le reste est replié ou à un clic (sections repliées, menu « Plus »). C'est la leçon de Notion : quand tout est accessible mais que rien ne guide, on se perd et on ne fait rien. |

## 4. Utilisateurs, appareils, langue

- **Aujourd'hui**, un seul utilisateur. **Plus tard**, d'autres personnes pourront créer leur compte et leur propre encyclopédie, et certaines fiches pourront devenir publiques. Il faut donc, dès l'étape 0 :
  - que chaque ligne appartienne à un compte (`owner_id`) ;
  - que la sécurité par ligne (RLS) soit active sur toutes les tables ;
  - que rien ne soit codé pour un utilisateur précis.
- **Appareils** : **PC d'abord**, fixe et portable (souris, clavier, grand écran). L'affichage s'adapte au téléphone (mise en page responsive) pour un usage d'appoint, sans optimisation spécifique pour l'instant. C'est une application web installable (PWA), y compris sur PC, et non une app native.
- **Connexion** : en ligne. Le hors-ligne viendra plus tard.
- **Langue** : interface en français uniquement. Regrouper les textes de l'interface dans des fichiers dédiés, sans système de traduction complet.

## 5. Concepts

| Concept | Définition |
|---|---|
| **Espace** | Un thème libre (Guitare, Japonais…), avec ses types, ses vues, son tableau de bord, ses compétences, ses formats d'entraînement et ses séances. |
| **Type de fiche** | Un modèle créé par l'utilisateur (Morceau, Jeu, Leçon vidéo, Notion…), avec ses champs. Un même type peut servir dans plusieurs espaces. |
| **Modèle de fiche** | Le contenu de départ d'un type : ses blocs, déjà réglés pour le domaine (« Ingrédients », « Rythme », « Séries »…). L'IA le propose à la création guidée ; il se modifie dans l'éditeur de types, dans la même liste que les champs (« Ce que contient une fiche ») : l'utilisateur n'a pas à distinguer un champ d'un bloc. Une nouvelle fiche du type s'ouvre avec ces blocs, vides (10.4). |
| **Fiche** | L'unité de contenu : un titre, des valeurs de champs, un contenu en blocs, des fichiers, des relations. **Tout est une fiche**, y compris les séances, compétences, objectifs, sources et entraînements (types système, 10.2). |
| **Appartenance** | Une fiche appartient à un ou plusieurs espaces ; seul un objectif peut n'en avoir aucun. Par exemple, la notion « Types primitifs » est une seule fiche, visible dans Java et dans C++. |
| **Champ** | Une donnée structurée d'un type : capo, BPM, note /20… Les genres de champ sont listés en 10.3. |
| **Bloc** | Un élément du contenu : texte, liste, code… et les blocs généraux (tableau, sections, étapes, grille, notation) que l'IA règle selon le domaine (10.4). Aucun bloc n'est propre à un domaine. |
| **Séance** | Une entrée du journal : date, durée facultative, résumé propre, texte brut, et liens vers les fiches et compétences concernées. |
| **Capture** | Le texte brut saisi par l'utilisateur ou transmis par Claude. Il est toujours conservé tel quel. |
| **Proposition** | Une modification suggérée par l'IA (créer une fiche, modifier un champ, relier, ajouter une preuve…). Elle est appliquée seule ou mise en attente de validation, selon 8.4. |
| **Compétence** | Une fiche système avec une liste de « choses à savoir » à cocher, un niveau, des preuves et des prérequis. |
| **Niveau** | 5 paliers : 0 Pas commencé · 1 Découverte · 2 En cours · 3 À l'aise · 4 Maîtrisé. L'app suggère, l'utilisateur décide. |
| **Preuve** | Un lien d'une séance, d'une fiche ou d'un entraînement vers une compétence. |
| **Entraînement** | Une série d'exercices ou de défis générée à la demande pour une compétence, une fiche ou un espace, dans des formats adaptés au thème. Ses résultats deviennent des preuves. |
| **Format d'exercice** | La forme d'un exercice : question ouverte, QCM, flashcard, traduction, reconnaissance, écriture manuscrite (photo), code, explication inverse, défi pratique (auto-évalué). Chaque espace a ses formats préférés. |
| **Objectif** | Une fiche système facultative : ce qu'on aimerait faire, apprendre ou obtenir, pour une année, pour un jour précis ou ni l'un ni l'autre (6.9). Sans aucune alerte. |
| **Source** | Un document importé (PDF, TXT, PPTX, transcription, repo GitHub, playlist) dont le texte est indexé et citable par page, diapositive ou horaire. |
| **Relation** | Un lien typé entre deux fiches : *fait partie de*, *prérequis de*, *lié à*. Le système gère aussi *preuve de* et *mentionne*. |
| **Vue** | Une façon d'afficher des fiches : tableau, galerie, colonnes, tier list, frise, calendrier, arbre, chemin, grille. Un espace s'ouvre sur « Toutes les fiches », ou sur la vue choisie pour s'ouvrir en premier (filtrée au besoin) ; un tableau ou une galerie montre 24 fiches, puis « Afficher plus ». |
| **Tableau de bord** | Un ensemble de widgets : un global, et un par espace. |
| **Profil IA** | Un résumé des niveaux par domaine, généré automatiquement, complété de notes libres. L'IA le lit avant de répondre. |
| **Action IA perso** | Un bouton créé par l'utilisateur (un nom et une consigne), attaché à un type de fiche ou à un espace. |
| **Étoffer** | Après une modification, une proposition discrète de compléter la fiche avec l'IA. |

## 6. Parcours principaux

### 6.1 Raconter sa séance (le geste central)

1. La zone « Qu'as-tu fait ? » est sur l'écran « Aujourd'hui », et un raccourci clavier l'ouvre depuis n'importe quel écran. L'utilisateur tape ou colle son texte, joint s'il veut des photos ou des fichiers, et peut indiquer l'espace. Un récit peut n'être qu'une photo. Ses fichiers restent avec lui : rangé, ils passent à sa séance ; jeté, ils partent avec lui (étape 12).
2. La capture est enregistrée immédiatement. Elle n'est jamais perdue, même si l'IA échoue ou si le quota est épuisé.
3. Deux choix : « Ranger avec l'IA » (l'action principale) ou « Ranger moi-même ».
4. En mode IA, le Bibliothécaire renvoie des propositions groupées (8.5). Exemple de référence : annexe A1.
5. Les propositions s'affichent en lignes courtes, cochées par défaut : on décoche ce qu'on refuse. Le détail d'une ligne (les différences, pour une modification) se déplie à la demande, et chaque ligne reste modifiable. Un seul bouton principal : « Tout valider », ou « Valider (n) » si des lignes sont décochées. À côté : « Modifier mon texte ».
6. L'application se fait en une transaction. Chaque fiche modifiée reçoit une version dans son historique, et tout est annulable.
7. Si l'IA échoue ou si le quota est épuisé, la capture attend dans « À ranger ». On peut la ranger à la main, ou plus tard.

Variante : raconter sa séance à Claude, dans l'application Claude (sur PC ou téléphone), grâce au connecteur (partie 9). Claude structure lui-même et passe par les mêmes propositions.

### 6.2 Créer un espace (création guidée)

1. L'utilisateur donne un nom (« Salle de sport ») et, s'il le souhaite, une phrase de contexte. Ses objectifs qui parlent de ce nom et n'ont pas encore d'espace sont proposés déjà cochés, les autres sans espace sont à un clic : ceux qu'il garde entrent dans l'espace avec sa création, et l'IA en tient compte dans ses questions et sa proposition.
2. L'IA pose 3 à 6 questions, une à la fois. Exemples :
   - Que veux-tu suivre ?
   - Quelles informations veux-tu garder pour chaque élément ?
   - Comment veux-tu voir ta progression ?
   - As-tu des compétences ou des objectifs à suivre ?
   - Comment aimes-tu t'entraîner sur ce thème ?

   L'utilisateur peut répondre « je ne sais pas » ou arrêter à tout moment.
3. L'IA propose des types et leurs champs, le modèle de fiche de chaque type (ses blocs, réglés pour le domaine : 10.4), des vues, des compétences (avec leurs choses à savoir), des formats d'entraînement et des widgets. Chaque élément se valide, se modifie ou se refuse. Ainsi, l'utilisateur n'a rien à construire à la main pour noter ce qui compte dans ce domaine : des rythmes pour la batterie, des ingrédients pour la cuisine, des séries pour la musculation.
4. « Commencer vide » reste toujours possible.
5. Par la suite, si des captures contiennent régulièrement une information sans champ correspondant, le Bibliothécaire peut proposer d'en créer un (« Ajouter "Charge (kg)" au type Exercice ? »). Cette proposition demande toujours une validation.

### 6.3 Poser une question (Mémoire)

- La question se pose dans « Chercher », ouvert depuis n'importe quel écran : la palette (Ctrl+K), ou l'écran du même nom (barre latérale, barre du bas au téléphone) avec son bouton « Demander à l'IA ». La réponse est en langage naturel, avec des sources cliquables : fiche, séance, journée, page de PDF, horaire de transcription.
- Exemples :
  - « Qu'est-ce que je n'ai pas encore vu en katakana ? »
  - « C'était quoi le grattage de Wonderwall ? »
  - « Quels jeux Switch 2 j'ai notés au-dessus de 16 ? »
  - « Où j'avais noté comment utiliser une Timeline en Blueprints ? »
- « Chercher » fait aussi une recherche classique, sans IA, dans les titres, les contenus et les champs.

### 6.4 Suivre une compétence

- Une compétence s'ouvre dans un panneau, à côté du chemin (ou de l'arbre) de son espace. Le panneau montre d'abord l'essentiel :
  - le niveau choisi et la progression (choses cochées sur le total) ;
  - la prochaine étape (6.7), avec son bouton : « S'entraîner » (6.6), « C'est vu »…
- Le reste est replié, une section ouverte à la fois :
  - les choses à savoir, cochables, chacune pouvant pointer vers sa preuve (en grille dès qu'il y en a 4, d'emblée quand elles sont courtes : des kana, des accords) ;
  - le niveau, avec la suggestion de l'app ;
  - les preuves, sur une frise ;
  - les prérequis, les compétences qu'elle débloque et les objectifs liés.
- Chaque espace a son arbre, le graphe des prérequis. Une suite linéaire peut s'afficher en « chemin », façon Duolingo, avec une bulle « Tu en es là » sur la dernière compétence travaillée.
- La suggestion de niveau suit une règle simple, sans IA (8.7). Sur demande, depuis le panneau, l'IA propose un parcours (rôle Coach).
- Les compétences peuvent être partagées : « Blueprints » appartient à UE5 et apparaît dans « Développement de jeux » par ses relations (annexe A5).

### 6.5 Étoffer une fiche

- Après l'enregistrement d'une fiche, une barre discrète propose « ✨ Étoffer ». Elle ne bloque rien et disparaît seule. Aucun appel IA n'a lieu tant qu'on ne clique pas.
- Au clic, l'IA propose de :
  - remplir des champs vides ;
  - relier la fiche à des fiches ou compétences existantes ;
  - ajouter une chose à savoir ;
  - compléter un champ depuis le web, si ce champ le permet (`web_fillable`) : « Compléter depuis le web » ouvre Claude, qui cherche et propose par le connecteur (8.3).

  Chaque proposition se valide.
- Désactivable par type de fiche.

### 6.6 S'entraîner

1. « S'entraîner » se lance depuis le panneau d'une compétence, depuis une fiche (morceau, leçon, note de cours…) ou depuis une prochaine étape proposée (6.7).
2. L'utilisateur choisit, ou garde les valeurs par défaut :
   - le format, parmi ceux de l'espace (définis à la création de l'espace et modifiables) ;
   - le nombre d'exercices et la difficulté, adaptée par défaut au niveau de la compétence ;
   - ou une demande libre : « 10 katakana à reconnaître », « un défi Blueprints sur les Timelines ».
3. L'app génère l'entraînement :
   - en mode `base` pour tout ce qui porte sur des notions (japonais, cours, notes UE5) : les exercices n'utilisent que ce que contient la base, en visant d'abord ce qui n'est pas encore maîtrisé ;
   - en mode `base_general` pour les défis pratiques qui demandent des connaissances générales (technique de guitare, game design), avec une étiquette qui le signale ;
   - sans IA quand c'est possible, par exemple la reconnaissance des kana à partir des choses à savoir de la compétence, ou des flashcards tirées des fiches.
4. L'utilisateur répond un exercice à la fois, dans une ergonomie inspirée de Duolingo, sans vies ni séries :
   - au clavier (texte, code, choix) ;
   - en photo, pour des réponses manuscrites ;
   - par auto-évaluation pour un défi pratique (Réussi, Presque, Pas encore), avec une note, un lien ou une capture d'écran facultatifs.
5. Correction :
   - immédiate et sans IA pour les formats fermés (QCM, reconnaissance, flashcards) ;
   - par l'IA pour les réponses ouvertes et les photos, en citant la notion concernée dans la base.
6. Bilan : une séance « Entraînement » est créée automatiquement, avec le score. L'app propose ensuite, en lignes cochées par défaut (comme en 6.1) : des preuves pour les compétences travaillées et de cocher les choses à savoir réussies. Un changement de niveau n'est pas proposé ici : il devient la prochaine étape de la compétence quand la suggestion diffère (6.7). Le bilan se termine par une seule idée pour la suite.
7. Un entraînement peut aussi partir d'exercices importés. Par exemple, une fiche d'exercices en PDF de « Cours de japonais ! » sert de source : l'IA en extrait les exercices et corrige les réponses, y compris manuscrites.

Formats typiques selon le thème (exemples, rien n'est codé en dur) :

| Thème | Formats typiques |
|---|---|
| Japonais | Reconnaissance (kana → romaji), écriture manuscrite (photo), traduction de phrases n'utilisant que les notions vues, QCM sur une leçon |
| Guitare | Défis pratiques (changement d'accords à un tempo donné, motif de grattage, passage d'un morceau), questions de théorie tirées des fiches |
| UE5 et développement de jeux | Défis pratiques (« crée un Blueprint qui… », mini-projet), questions ouvertes, explication inverse (« explique avec tes mots ») |
| École | Questions ouvertes, QCM, exercices types à partir des notes et des PDF de cours. Les révisions et les examens blancs sur documents se font dans Gemini Notebook (8.9). |

### 6.7 Savoir quoi faire ensuite

Le but : qu'on ne se perde jamais dans l'app, sans qu'elle devienne un coach qui pousse (P2, P11).

- **Où** : en haut de « Aujourd'hui » (« Une idée pour la suite »), dans le panneau d'une compétence (« Prochaine étape ») et à la fin d'un bilan d'entraînement.
- **Une seule idée à la fois**, avec sa raison en une phrase (« Tu les as vus hier en leçon vidéo… ») et un seul bouton qui y mène.
- **Sans pression** : ni échéance, ni compteur, ni couleur d'alerte. « Autre idée » en propose une autre (trois au plus, puis on revient à la première). « Pas maintenant » la masque jusqu'au lendemain. Le tout se désactive dans les réglages.
- **Une règle simple, sans IA**, appliquée dans cet ordre :
  1. des choses à savoir « en cours » (par exemple des cases de grille) : les réviser, avec une durée estimée ;
  2. la prochaine chose à savoir non cochée, ou la prochaine leçon d'une playlist importée ;
  3. une difficulté notée dans une séance récente (« Je bloque sur Em7 → G »), repérée par le Bibliothécaire lors du rangement ;
  4. une idée notée « pour la suite » dans une fiche ;
  5. une suggestion de niveau différente du niveau choisi (8.7).
- Sur « Aujourd'hui », l'espace le plus récemment actif passe en premier : juste après une séance de guitare, l'idée porte sur la guitare.
- Quand aucune règle ne s'applique, l'app n'invente pas de tâche : le panneau le dit simplement (« Tout est coché, rien ne presse ici. ») et la carte d'« Aujourd'hui » disparaît.
- Pour aller plus loin, le parcours du Coach reste disponible à la demande, depuis le panneau d'une compétence (6.4).

### 6.8 Revoir ses journées

Le but : se souvenir de chaque jour, puis de l'année, sans rien de plus à tenir à jour (étape 14).

- **Où** : l'écran « Calendrier ». Un jour montre ses séances, ce qui a avancé et les fiches ajoutées. On peut lui donner une note sur 5 étoiles et un mot.
- **Ce qui compte comme une avancée** : une compétence qui monte de niveau, une chose à savoir cochée, un objectif atteint ; et, pour les types créés par l'utilisateur, un statut choisi (sauf le premier de sa liste, où tout commence), une case cochée, un nombre ou une durée qui a grandi (heures jouées, page atteinte, record). Une compétence travaillée dans une séance est montrée, sans être comptée.
- **Le bon jour** : ce qu'une séance a fait avancer est au jour de la séance, même validé plus tard ; le reste, au jour où on l'a changé.
- **Les récaps** : un mois et une année se résument à partir de leurs jours, sans IA : le temps donné à chaque espace, les objectifs atteints, les compétences (du premier niveau au dernier, et ce qui a été appris), les fiches qui ont avancé, regroupées par état (« Jeu · Fini »), et les journées notées 4 ou 5 étoiles, avec leur mot. L'année tient en un écran : douze petits mois, chaque jour coloré par sa note.
- **Raconté par l'IA, sur demande** : la Mémoire (8.6) et Claude (9) lisent les journées d'une période, jusqu'à un an : « Raconte-moi mon mois de décembre ». Une journée est une source, citée par une puce qui l'ouvre dans le calendrier.
- **Des constats, jamais des objectifs** (P2) : rien de ce qui recule, aucun jour vide montré du doigt, pas de série, aucune période comparée à une autre, aucune liste de mauvaises journées. L'app ne demande jamais de noter une journée.

### 6.9 Écrire ce qu'on aimerait faire dans l'année

Le but : garder un fil conducteur pour l'année, sans en faire une liste de devoirs (étape 15).

- **Où** : l'écran « Calendrier », vue « Année ». À côté des douze mois (dessous sur un écran étroit), « Ce que tu aimerais faire en 2027 » : ce qu'on voulait et ce qu'on a fait, sur le même écran.
- **Quoi** : des compétences, des envies, des choses à apprendre ou à obtenir. Un objectif par ligne ; Entrée l'ajoute et la zone attend le suivant ; une liste collée en fait autant d'objectifs. Rien d'autre n'est demandé : ni catégorie, ni date, ni espace. Un espace peut être donné, et c'est lui qui dit le thème.
- **Un objectif peut précéder son espace** : « Commencer la guitare électrique » s'écrit sans espace, et le rejoint le jour où il est créé (6.2). L'espace se crée aussi depuis l'objectif lui-même, ou depuis toute autre fiche : « Nouvel espace », dans le menu de ses espaces.
- **Ce sont les objectifs des espaces** : la même fiche se voit dans son espace, où une seule ligne sous le nom de l'espace les dit tous et se déplie, et dans le calendrier. Elle s'ouvre, avec ses notes, sa date visée si on en veut une, et les compétences qui la servent ; la ligne dit alors où elles en sont (« Hiragana : 6 sur 7 »).
- **Atteint** : on coche, et la ligne garde le jour. Elle reste à sa place, comme sur une liste de papier.
- **D'une année à l'autre** : un objectif passe à l'année suivante en un geste, ou s'y reprend (« Reprendre un objectif ») s'il n'a pas d'année ou s'il vient d'une année passée. L'app ne déplace rien d'elle-même. Une année passée montre ce qu'on voulait y faire.
- **Un petit rappel sur « Aujourd'hui »** : en dernier et en petit, trois objectifs encore ouverts de l'année au plus (les trois suivants le lendemain) et le lien vers tous. Rien à cocher, aucun nombre.
- **Un fil, pas une dette** (P2) : ni pourcentage, ni nombre restant, ni notification, ni « en retard ». Ce qui n'est pas atteint est seulement encore ouvert, et l'IA en parle ainsi.

## 7. Écrans

**La règle à l'écran** (ajoutée le 2026-12-29, plan ligne 55) : ce que tu racontes devient une séance, datée, dans le Journal ; un espace montre ce que tu y as fait (ses dernières séances) et ce que tu y suis (ses fiches) ; l'IA relie les deux, et une fiche montre les séances qui parlent d'elle. Compétences, objectifs, entraînements et tableaux de bord sont en plus, pour suivre une progression.

**Navigation.** Sur PC, une barre latérale sobre : Aujourd'hui · Journal · Calendrier · un lien par espace · Chercher (Ctrl+K). Les compétences et les entraînements se trouvent dans leur espace. Un raccourci clavier ouvre la capture depuis n'importe quel écran. En haut de la barre, une flèche ramène à l'écran précédent, là où on l'avait laissé : elle est sur tous les écrans, car l'app installée n'a pas celle du navigateur (un entraînement, en plein écran, a sa croix à la même place). Sans écran derrière, elle mène à « Aujourd'hui ». Fermer ce qu'on a ouvert depuis un écran (une compétence, un entraînement) y ramène de la même façon. Sur téléphone (étape 8), une barre en bas avec un + central ; le calendrier et les espaces sont dans son menu.

| Écran | Contenu |
|---|---|
| Aujourd'hui | Une idée pour la suite (6.7) et la zone « Qu'as-tu fait ? ». Dessous, en petit : un lien vers « À ranger » s'il reste des captures, et trois objectifs de l'année au plus (6.9). Rien qui ressemble à une liste de tâches. |
| Journal | Le fil des séances et des entraînements (cartes avec espace, durée, photos, score), filtrable par espace. Le tableau de bord global y est replié. |
| Calendrier | Les jours d'un mois (6.8) ; sur chacun, sa note, les espaces de ses séances, le début de son mot, ses avancées et son temps. Le jour choisi s'ouvre à côté, ou dessous sur un écran étroit ; sans jour choisi, c'est le récap du mois. « Mois \| Année » passe à l'année en un écran, avec ce qu'on aimerait y faire à côté (6.9) et son récap dessous. |
| À ranger | Captures non traitées et propositions en attente. |
| Espace | En-tête (nom, couleur), ses objectifs en une ligne discrète, et chemin (ou arbre) de compétences ; une compétence s'ouvre dans un panneau à côté (6.4). Puis ses trois dernières séances, avec un lien vers toutes dans le Journal, et en dernier ses fiches et leurs vues (la seule partie qui peut être longue). Dans un menu « Plus » : actions IA, tableau de bord de l'espace, nouvel objectif, imports et export, réglages de l'espace. |
| Fiche | Titre, champs et contenu en blocs, plus « S'entraîner » quand la fiche s'y prête. Les séances qui parlent d'elle, à part et ouvertes, les plus récentes d'abord. Repliés ou dans un menu : « Texte d'origine », fichiers et sources, relations (dont les liens entrants), historique des versions, actions IA, Étoffer. |
| Entraînement | Plein écran, un exercice à la fois : réponse au clavier, en photo ou par auto-évaluation, puis correction et bilan (6.6). |
| Création d'espace | Une courte conversation guidée (6.2). |
| Réglages | Compte, politique de validation, profil IA (lecture et notes), types de fiches, formats d'entraînement par espace, actions IA perso, « Une idée pour la suite » (activée ou non), consommation IA du jour, export, connecteur Claude (mode d'emploi, jetons actifs). |
| Page publique (plus tard) | Lecture seule d'une fiche rendue publique. |

**7.1 Tableaux de bord.** Cinq sortes de widgets, les mêmes pour le tableau global et pour celui d'un espace, chacune réglée pour ce qu'elle montre : *Chiffre* (combien de séances ou de fiches d'un type, le temps passé, ou le total d'un champ nombre ou durée, sur le mois, l'année ou depuis toujours), *Au fil des mois* (le même nombre, mois par mois), *Compétences* (celles en cours, avec leur progression), *Dernières fiches* (séances, fiches d'un type ou d'une vue) et *Objectifs* (en cours, avec leur date s'ils en ont une ; celui du Journal mène à ceux de l'année). Aucun ne presse (P2) : ni série, ni retard, ni compte à rebours. Le tableau global montre au départ, pour chaque espace, le premier widget de son tableau (hors compétences et objectifs, sinon son temps de séance du mois), ce temps mois par mois, les compétences en cours et les objectifs ; celui d'un espace, son temps du mois, ses compétences en cours et ses dernières séances, ou les widgets que la création guidée a proposés (6.2).

**Style** : thème sombre, seul thème au départ. Des écrans sobres : une action principale par écran (P11), peu de texte, le reste replié. Maquette de référence pour PC : le canvas « DamdiPedia v2 — maquette PC » (https://claude.ai/artifact/WhR5r3zFf3gzUpYS6QcD7V), avec trois écrans : Aujourd'hui, Espace Japonais, Entraînement. Les références choisies viennent d'applis mobiles ; on en reprend l'esprit sur grand écran :
- Duolingo : couleurs franches sur fond sombre, gros boutons arrondis, animations de réussite, chemin de progression, et l'écran d'exercice (un exercice à la fois, retour immédiat).
- Instagram : le fil des séances (Journal), la grille de couvertures.
- BeReal : la capture en un geste, l'interface sobre.

À ne **pas** reprendre : séries, notifications, ligues, vies, rappels quotidiens, ni l'espace de travail à la Notion où tout est accessible mais où rien ne guide.

## 8. IA

### 8.1 Moteurs

Contrainte : **aucun coût en plus des abonnements existants**, Claude Pro et Google AI Plus. Aucun des deux ne donne accès à une API. L'IA intégrée à l'app passe donc par le niveau gratuit de l'API Gemini.

| Moteur | Sert à | Mise en œuvre |
|---|---|---|
| API Gemini, niveau gratuit | Toute l'IA intégrée à l'app : Bibliothécaire, Mémoire, réécriture, Étoffer, création guidée, entraînements (génération et correction), transcription, actions perso | Appelée uniquement depuis le Worker `api` : la clé n'est jamais côté client. Modèle principal : Gemini 3.5 Flash Lite, identifiant `gemini-3.5-flash-lite`, depuis le 2026-12-15 (avant : Gemini 4 Hydrogen, `gemini-4-hydrogen`, le seul Gemini 4 de texte gratuit, mais limité à 20 appels par jour et souvent surchargé). Une exception : les vidéos YouTube, regardées d'abord par les deux modèles qui situent bien les phrases (8.8). La documentation ne publie pas ses quotas gratuits : ils ne sont visibles que dans AI Studio. Les quotas sont comptés par projet et remis à zéro à minuit, heure du Pacifique (vers 9 h à Paris). |
| Claude (abonnement Pro), via le connecteur MCP | Conversations sur la base : bilans et parcours (Coach), correction sur photo (Correcteur), exercices à la volée, saisie de séance | Serveur MCP distant (partie 9), ajouté par l'utilisateur comme connecteur personnalisé. |
| Gemini Notebook (ex-NotebookLM ; limites relevées par Google AI Plus, existe aussi en gratuit) | Prof, pour les documents de cours : quiz, flashcards, fiches de révision et examens blancs | Hors de l'app : un lien vers le carnet depuis une fiche ou un espace, et un export de fiches comme source (8.9). |
| Application Gemini | Rien pour l'instant | Ses connecteurs personnalisés (MCP) sont réservés aux États-Unis à ce jour. Le serveur MCP standard de la partie 9 y fonctionnera tel quel s'ils arrivent en France. |

**Couche interchangeable.** Tout appel passe par une interface unique (`generateText`, `generateStructured(schema)`, `stream`, `transcribe`). Changer de fournisseur, par exemple pour l'API Claude, revient à écrire un adaptateur et à changer une variable. Aucun identifiant de modèle n'est codé en dur hors de la configuration, sauf les deux qui regardent les vidéos : ils sont là pour une qualité mesurée, et en changer demande de mesurer à nouveau. Une configuration manquante provoque une erreur explicite au démarrage, jamais un repli silencieux.

**Économie de quota.**
- Envoyer des contextes courts et ciblés : chercher d'abord, n'envoyer que l'utile, jamais toute la base.
- Utiliser un modèle plus léger pour les tâches simples, s'il en existe un en gratuit.
- Faire sans IA tout ce qui peut l'être : générer des exercices à partir de données déjà structurées, corriger les formats fermés.
- Mettre en cache les résultats qui ne changent pas, comme le résumé d'une source inchangée.
- Journaliser chaque appel (`ai_usage`) et afficher la consommation du jour dans les réglages.
- Quand le quota est atteint, afficher un message clair : « Quota IA du jour atteint (retour vers 9 h). Ta capture est gardée dans "À ranger". Tu peux aussi la raconter à Claude. »

### 8.2 Rôles, par priorité

| Rôle | Ce qu'il fait | Où |
|---|---|---|
| 1. Bibliothécaire | Structure les captures, range, réécrit proprement, propose des champs et des vues, Étoffer, création guidée | App, et Claude via le connecteur |
| 2. Mémoire | Répond aux questions avec sources, lit les sources (PDF, PPTX, repos), transcrit | App, et Claude via le connecteur |
| 3. Coach | Bilans, parcours d'apprentissage, conseils adaptés aux niveaux | Surtout Claude ; dans l'app, « Proposer un parcours » sur une compétence |
| 4. Correcteur | Corrige les entraînements, y compris des photos de réponses manuscrites (kana) | App (étape 5) ; Claude via le connecteur dès l'étape 4 |
| 5. Prof | Génère des exercices et des entraînements adaptés au thème et au niveau ; révisions et examens blancs sur les documents de cours | App (étape 5) pour les entraînements ; Gemini Notebook pour les documents de cours (décidé) |

### 8.3 Règles de connaissance (base close)

Chaque tâche IA déclare un mode :

| Mode | Utilisé pour | Règle | Étiquette affichée |
|---|---|---|---|
| `base` | Résumés, fiches de révision, exercices sur les notions vues, corrections ; barre de questions par défaut | Uniquement les données de l'utilisateur. Si elles ne suffisent pas, le dire et suggérer quoi ajouter. Ne jamais inventer. | 📚 Ta base |
| `base_general` | Conseils, parcours, explications, défis pratiques (technique de guitare, game design) | Connaissance générale autorisée. Chaque apport extérieur à la base est signalé. | 🧠 Connaissance générale |
| `web` | Compléter une fiche (jeu : durée moyenne, prix, note globale) ; conseils avec recherche | Recherche web côté Claude, par le connecteur (8.6) : l’ancrage Google Search de Gemini n’est pas gratuit sur les modèles Gemini 3 (vérifié le 2026-12-24). Chaque information porte son URL. | 🌐 Web, avec lien |

**Citations.** Format interne :
- `[[e:<entry_id>]]` pour une fiche ;
- `[[p:<file_id>#<page>]]` pour une page ou une diapositive ;
- `[[t:<transcript_id>@<seconds>]]` pour un horaire.

Elles s'affichent en puces cliquables. Une réponse en mode `base` sans citation est un bug.

### 8.4 Politique de validation

Les valeurs par défaut ci-dessous sont modifiables dans les réglages.

| Opération | Par défaut |
|---|---|
| Créer une séance (y compris le bilan d'un entraînement) | Automatique (annulable) |
| Créer une fiche | À valider |
| Modifier une fiche existante | À valider, avec l'aperçu des différences |
| Réécrire proprement | À valider au début ; peut passer en automatique, type par type |
| Relier, ajouter une preuve, cocher une chose à savoir | À valider (regroupées dans « Tout valider ») |
| Changer un niveau | Toujours à valider |
| Ajouter un type, un champ, une vue ou une compétence | Toujours à valider |
| Supprimer | Impossible pour l'IA : aucune opération de suppression ne lui est exposée |

### 8.5 Bibliothécaire : traitement d'une capture

1. **Contexte envoyé** :
   - le profil IA ;
   - la liste des espaces ;
   - les types des espaces probables, avec leurs définitions de champs ;
   - les fiches candidates, avec leurs champs : celles que trouve une recherche plein texte sur les termes de la capture, plus les fiches récentes ;
   - les compétences des espaces probables (titres et choses à savoir non cochées) ;
   - les photos jointes au récit, cinq au plus, que l'IA lit, et le nom des autres fichiers (étape 12) ;
   - la date et l'heure.
2. **Sortie structurée** : un JSON validé par un schéma zod, partagé entre le front et le Worker. Il contient une séance (espace, date, durée si elle est mentionnée, résumé propre) et une liste d'opérations (`ai_proposals.op`). Chaque opération porte une justification courte et cite la phrase de la capture qui la motive.
3. **Contrôle** :
   - rejeter les opérations invalides : identifiant inexistant, champ inconnu, type de valeur incorrect ;
   - ne jamais faire comme si une fiche existait : si elle n'existe pas, proposer de la créer ;
   - appliquer la politique 8.4.
4. **Application** : les propositions sont enregistrées et affichées, puis appliquées en une transaction par une fonction SQL (`apply_proposals`).
5. **Tests** : les captures de référence (annexe A) et les propositions attendues servent de tests de non-régression des prompts.

### 8.6 Mémoire : la barre de questions

- Une boucle d'outils (function calling) tourne dans le Worker, en 6 étapes au plus. Outils :
  - `search_entries(query, space?, type?, limit)`
  - `get_entry(id)`
  - `list_sessions(space?, from?, to?)`
  - `list_days(from, to)` : ses journées (6.8), avec leur note et leur mot
  - `get_skill_tree(space)`
  - `search_sources(query)` : pages de PDF, diapositives, segments de transcription
  - `read_repo_file(entry_id, path)`
- La réponse arrive en streaming, en mode `base` par défaut. Un bouton « Élargir » passe à la connaissance générale, puis au web.

### 8.7 Profil IA et niveaux

- **Profil IA, généré sans appel IA** : pour chaque espace, la liste des compétences avec leur niveau, plus les notes libres de l'utilisateur (par exemple « suit la chaîne YouTube Cours de japonais ! »). Il est mis à jour à chaque changement de niveau, injecté en version courte dans toutes les tâches IA, et exposé au connecteur (`get_profile`).
- **Pas de ton différent par espace** : jugé gadget.
- **Suggestion de niveau** : une règle simple et sans IA, à affiner à l'usage, selon la part des choses à savoir cochées :
  - 0 % : Pas commencé ;
  - 1 à 25 % : Découverte ;
  - 26 à 70 % : En cours ;
  - 71 à 99 % : À l'aise ;
  - 100 %, avec au moins une preuve : Maîtrisé.

  Le niveau affiché est celui que l'utilisateur a choisi. La suggestion apparaît à côté quand elle diffère.

### 8.8 Sources : extraction et transcription

| Source | Traitement |
|---|---|
| PDF | Texte extrait page par page dans le navigateur (pdf.js) et enregistré dans `file_pages`, donc citable par page. L'IA peut aussi recevoir le PDF lui-même, que Gemini sait lire. |
| PPTX | Texte des diapositives et des notes extrait (un PPTX est une archive ZIP de XML, lisible avec JSZip). Une diapositive = une page. |
| TXT, Markdown | Indexés tels quels. |
| MP4 (cours enregistrés) | **La vidéo n'est ni envoyée ni stockée.** L'audio est extrait dans le navigateur (**à prototyper** : ffmpeg.wasm ou WebCodecs), découpé en morceaux d'environ 10 minutes, puis transcrit avec horodatage. Modèle **à comparer** : Gemini 4 Hydrogen, ou `gemini-transcribe-1`, qui a son propre quota gratuit. Les horaires de chaque morceau sont décalés pour correspondre à la vidéo complète, puis enregistrés dans `transcripts`. L'app affiche les horaires, et l'utilisateur ouvre sa vidéo dans son propre lecteur. |
| Vidéo YouTube | Chaque phrase a un lien avec son horaire (`&t=<secondes>s`), qui ouvre la vidéo 3 secondes avant. Gemini transcrit une vidéo publique depuis son lien, par passages de 10 minutes. Les horaires comptent autant que les mots : `gemini-4-hydrogen` puis `gemini-3.8-flash`, qui situent bien les phrases, sont essayés d'abord (20 appels gratuits par jour chacun, soit six heures de vidéo environ). Quand ils n'ont plus d'appels ou ne répondent pas, le modèle de l'app prend le relais : la fiche dit que ses moments peuvent être décalés et propose de « Transcrire de nouveau ». L'ancienne transcription reste jusqu'à ce que la nouvelle soit complète, et ce qui menait à l'un de ses moments (choses à savoir, exercices) suit sa phrase. |
| Citation d'une vidéo ou d'un cours | Un exercice mène à la phrase qui donne sa réponse, une chose à savoir à celle qui en parle, et non au début du passage que l'IA a lu. |
| Playlist YouTube | Import par l'API YouTube Data (clé dans le Worker) : une fiche « Leçon vidéo » par vidéo, avec titre, lien, ordre et statut vue / pas vue. Premier cas : la playlist « Cours de japonais ! ». |
| Repo GitHub | Description, sujets, langages, README, arborescence et date du dernier commit, via l'API GitHub. Le code n'est lu que sur demande (`read_repo_file`). Repos privés : avec un jeton GitHub en lecture seule donné dans Réglages (étape 10). |
| Photos | Jointes aux séances, aux fiches et aux réponses d'entraînement. Lues par l'IA pour la correction : via Claude dès l'étape 4, dans l'app à l'étape 5. JPEG, PNG, WebP, et HEIC (les photos de beaucoup de téléphones), converties en JPEG sur l'appareil. |

### 8.9 Pont vers Gemini Notebook

- **Décidé** : les révisions et les examens blancs sur les documents de cours se font dans Gemini Notebook. L'app ne les reconstruit pas.
- Un genre de champ `notebook_link` relie un espace ou une fiche à son carnet (par exemple un module de cours, ou la chaîne « Cours de japonais ! »).
- « Exporter pour Gemini Notebook » produit un fichier contenant les fiches choisies (par exemple toutes les notions d'un module), à ajouter comme source. Format : Markdown, que Gemini Notebook accepte comme source (vérifié, voir docs/decisions.md, 2026-12-21).
- Au retour, l'utilisateur raconte son résultat (« examen blanc du chapitre 3 sur Gemini Notebook : 14/20 »), qui devient une séance et une preuve.

### 8.10 Entraînement : génération et correction

- **Contexte de génération** :
  - la cible : une compétence (choses à savoir cochées ou non, niveau), une fiche ou un espace ;
  - les fiches et sources liées : pages de leçon, notes, extraits de PDF ;
  - les formats d'entraînement de l'espace ;
  - les derniers résultats sur la même cible, pour viser les erreurs et éviter les répétitions ;
  - le profil IA.
- **Sortie structurée** (schéma zod) : une liste d'exercices `{ kind, prompt, choices?, expected, rubric, targets, citations }`. `targets` désigne les choses à savoir visées. La réponse attendue n'est pas montrée avant la correction.
- **Règle `base`** : en mode `base`, un exercice qui porte sur une notion absente de la base est un bug. Une carte ou un QCM s'apprend tel quel : ce qui s'affiche sous la réponse vient d'un passage cité, ou ne s'affiche pas.
- **Une base qui ne donne que des noms** (des choses à savoir, sans note ni leçon) : `base_general`, étiqueté, et les cartes et QCM associent seulement une chose et ce qu'elle veut dire.
- **Correction** :
  - formats fermés : comparaison locale, sans IA, avec tolérance pour les variantes de romaji (« shi » / « si », « tsu » / « tu ») ;
  - réponses ouvertes : l'IA compare à `expected` et `rubric`, puis rend `correct`, `partial` ou `wrong`, un retour court et la citation de la notion ;
  - photos : l'IA lit l'image (vision), puis corrige comme ci-dessus. **À tester tôt** sur des kana manuscrits ;
  - défis pratiques : auto-évaluation.
- **Économie de quota** :
  - générer tout l'entraînement en un seul appel ;
  - corriger les réponses ouvertes par lot, en un appel à la fin. La correction au fur et à mesure reste possible en option.
- **Bilan** : score, séance automatique, puis propositions (preuves, choses à savoir, niveau) selon 8.4.

### 8.11 Actions IA perso et automatisations (étape 7)

- Une action perso se définit par :
  - un nom et une icône ;
  - une consigne ;
  - un type de fiche ou un espace ;
  - un mode de connaissance (8.3) ;
  - une sortie : réponse affichée, propositions ou nouvelle fiche.
- Exemples : annexe A6.
- Des actions sont fournies d'office, et modifiables : Résumer, Fiche de révision (mode `base`). Les exercices passent par « S'entraîner » (6.6).
- Mise en œuvre (étape 7) : une action est lancée par la Mémoire (8.6), centrée sur la fiche, qu'elle lit d'abord ; sa réponse s'affiche sur la fiche avec ses citations. Le mode web passe par Claude (8.3, complétion web). Créées et modifiées dans Réglages → « Actions IA », lancées depuis le menu « Plus » de la fiche. Une action fournie n'est stockée qu'une fois modifiée ; retirée, elle est masquée. Sortie « nouvelle fiche » : la réponse est montrée, la personne crée la fiche d'un geste (reliée à celle de départ). Sortie « propositions » : valeurs de champs et liens, validés comme ceux d'Étoffer (8.4). Une action peut aussi porter sur un espace entier, sur ses 7, 30 ou 365 derniers jours ou sur tout (« Bilan du mois », fournie) : lancée depuis l'espace, elle lit d'abord ses séances de la période et ses compétences. La création guidée (6.2) propose des actions pour l'espace, à garder ou non.
- Les automatisations « quand… alors… » (étape 7, lot 4, pour le besoin apparu : une compétence commencée passe d'elle-même « En cours ») : une règle sur les fiches d'un type change un de leurs champs à choix (liste, statut, case à cocher, niveau d'une compétence), quand la personne y travaille (une séance ou un entraînement cite la fiche, ou une de ses choses à savoir est cochée) ou quand un autre de leurs champs prend une valeur ; seulement depuis des valeurs données, si elle le précise. La base les fait tourner, quelle que soit l'origine du changement, et garde une version. Créées dans Réglages → « Automatisations », proposées par la création guidée (6.2) ; une règle fournie : « Pas commencé » → « En cours » pour une compétence travaillée. Elles ne notifient jamais.

## 9. Connecteur MCP

Il sert à Claude dès maintenant, et pourra servir à Gemini si ses connecteurs ouvrent en France.

- **Serveur** : MCP distant sur Cloudflare Workers, avec le transport HTTP standard de la spécification MCP (Streamable HTTP).
- **Authentification** : OAuth 2.1, selon la spécification d'autorisation MCP en vigueur (PKCE ; mode d'enregistrement des clients pris en charge par Claude : **à vérifier**). **À choisir** : la bibliothèque OAuth de Cloudflare Workers ou, s'il convient, le serveur OAuth de Supabase Auth.
- **Identité** : le compte DamdiPedia (Supabase Auth). Chaque utilisateur relie son propre compte Claude.
- **Ajout** : sur claude.ai (web ou bureau), dans les connecteurs, ajouter un connecteur personnalisé avec l'URL du serveur. Une fois ajouté, il est aussi utilisable sur mobile.
- **Outils de lecture** : `search`, `get_entry`, `list_spaces`, `get_space_overview`, `list_sessions`, `list_days`, `list_trainings`, `get_skill_tree`, `get_skill`, `get_profile`, `get_transcript`, `search_sources`.
- **Les objectifs** se lisent avec les compétences (`get_skill_tree`, `get_space_overview`) : leur état, l'année ou le jour visé, les compétences qui les servent. `list_days` les donne aussi quand la période dépasse un mois.
- **Outils d'écriture** :
  - `log_session(space, text, date?, duration_min?)` : automatique, conformément à 8.4 ;
  - `propose_changes(ops[])` : crée des propositions et renvoie un résumé lisible avec leurs identifiants ;
  - `apply_proposals(ids[])` : à appeler seulement après l'accord explicite de l'utilisateur dans la conversation ;
  - aucun outil de suppression.
- **Descriptions d'outils** : elles guident Claude (base close, citer les fiches, demander confirmation avant `apply_proposals`).
- **Traçabilité** : tout ce qui est écrit via MCP est tracé (versions avec l'acteur `ai_mcp`) et visible dans l'app.
- **Sécurité** :
  - jetons à durée limitée, révocables depuis les réglages ;
  - limitation de débit ;
  - requêtes exécutées avec les droits de l'utilisateur (RLS), jamais avec la clé de service sans filtre sur le propriétaire.

## 10. Modèle de données (Supabase / Postgres)

**Conventions** :
- `id uuid`, par défaut `gen_random_uuid()` ;
- `owner_id uuid not null`, qui référence `auth.users`, sur toutes les tables de données ;
- `created_at` et `updated_at` en `timestamptz` ;
- RLS active partout, avec la politique `owner_id = auth.uid()` en lecture comme en écriture ;
- migrations SQL versionnées dans `supabase/migrations/`.

### 10.1 Tables

```text
profiles            id (= auth.users.id), display_name, created_at
user_settings       owner_id PK, validation jsonb (op → 'auto' | 'confirm'), ai jsonb, ui jsonb

spaces              id, owner_id, name, icon, color, description, position, archived_at,
                    settings jsonb  -- formats d'entraînement préférés…
entry_types         id, owner_id, name, icon, color,
                    system_kind null | 'session' | 'skill' | 'goal' | 'source' | 'training',
                    fields jsonb   -- définitions de champs (10.3)
                    display jsonb  -- champ de couverture, champ de sous-titre…
                    template jsonb -- modèle de fiche : le document de départ, ses blocs réglés (10.4)
type_spaces         type_id, space_id                      -- types proposés dans un espace

entries             id, owner_id, type_id, title,
                    fields jsonb        -- valeurs { [field_key]: value } (+ "_sources": { [field_key]: url })
                    content jsonb       -- document Tiptap
                    content_text text   -- texte brut tiré de content (recherche, IA)
                    raw_text text       -- saisie d'origine quand l'IA a réécrit
                    visibility 'private' | 'public', public_slug unique null,
                    search tsvector     -- généré (10.5)
                    deleted_at          -- corbeille, purge après 30 jours
entry_spaces        entry_id, space_id                     -- PK (entry_id, space_id)
relations           id, owner_id, from_id, to_id,
                    kind 'part_of' | 'prerequisite_of' | 'related_to' | 'evidence_for' | 'mentions',
                    note, unique (from_id, to_id, kind)
entry_versions      id, owner_id, entry_id, snapshot jsonb,
                    actor 'user' | 'ai_app' | 'ai_mcp' | 'import', reason, created_at
entry_changes       id, owner_id, entry_id, field, value_before jsonb, value_after jsonb,
                    session_id null, created_at
                    -- un niveau, un statut, une case, un nombre qui change (6.8) ; écrite par la base seule
day_notes           owner_id, day, rating null (1 à 5), note   -- PK (owner_id, day) ; la note et le mot d'un jour

skill_items         id, owner_id, skill_id (→ entries), label, position,
                    done bool, done_at, evidence_entry_id null

training_items      id, owner_id, training_id (→ entries), position,
                    kind 'open' | 'mcq' | 'flashcard' | 'translation' | 'recognition'
                       | 'handwriting' | 'code' | 'reverse_explanation' | 'practical',
                    prompt jsonb, expected jsonb, rubric text,
                    targets jsonb (ids de skill_items), citations jsonb,
                    answer jsonb, answer_file_id null,
                    result null | 'correct' | 'partial' | 'wrong' | 'skipped',
                    self_assessed bool, feedback text, answered_at

captures            id, owner_id, raw_text (vide si le récit n'est que des fichiers), origin 'app' | 'mcp',
                    mode 'manual' | 'ai', status 'new' | 'proposed' | 'done' | 'discarded',
                    session_entry_id null
ai_proposals        id, owner_id, capture_id null, origin 'app' | 'mcp',
                    op 'create_entry' | 'update_entry' | 'rewrite_entry' | 'link' | 'add_evidence'
                       | 'check_item' | 'set_level' | 'create_type' | 'add_field'
                       | 'create_view' | 'create_skill',
                    target_entry_id null, payload jsonb, preview jsonb, reason text,
                    status 'pending' | 'applied' | 'rejected', decided_at
ai_profile          owner_id PK, generated text, notes text, updated_at
ai_actions          id, owner_id, name, icon, instruction, type_id null, space_id null,
                    knowledge 'base' | 'base_general' | 'web',
                    output 'answer' | 'proposals' | 'new_entry', position
ai_usage            id, owner_id, feature, model, input_tokens, output_tokens, ok bool, created_at

files               id, owner_id, entry_id null, capture_id null, bucket, path, name, mime, size_bytes,
                    -- d'une fiche, ou d'un récit (étape 12) : rangé, il passe à sa séance
                    kind 'pdf' | 'pptx' | 'txt' | 'image' | 'audio' | 'other',
                    extract_status, page_count
file_pages          id, owner_id, file_id, page, text, search tsvector
transcripts         id, owner_id, entry_id, source_kind 'mp4' | 'audio' | 'youtube',
                    source_ref, language, duration_s,
                    exact_times null   -- écrite par un modèle qui situe bien les phrases (8.8)
transcript_segments id, owner_id, transcript_id, start_s, end_s, text, search tsvector

views               id, owner_id, space_id null, type_id null, name,
                    layout 'table' | 'gallery' | 'board' | 'tierlist' | 'timeline'
                         | 'calendar' | 'tree' | 'path' | 'grid',
                    config jsonb (filtres, tris, regroupement, champs visibles, paliers…), position
tierlist_placements view_id, entry_id, tier, rank          -- PK (view_id, entry_id)
dashboards          id, owner_id, space_id null (null = global), widgets jsonb

-- plus tard
automations         id, owner_id, trigger jsonb, action jsonb, enabled
```

### 10.2 Types système

Ils sont créés pour chaque compte à l'inscription. Ce ne sont pas des modèles de thème : ils portent les comportements spéciaux. L'utilisateur peut leur ajouter des champs, mais pas les supprimer.

| `system_kind` | Rôle | Champs réservés (dans `fields`) |
|---|---|---|
| `session` | Séance du journal | `date` (timestamptz), `duration_min` (facultatif) |
| `skill` | Compétence | `level` (0-4), `level_suggested` (0-4), `level_set_at` |
| `goal` | Objectif | `year` (facultative), `target_date` (facultative ; son année vaut `year` quand celle-ci manque), `status` (ouvert, atteint, abandonné) |
| `source` | Document importé | `source_kind` (pdf, pptx, txt, mp4, youtube, playlist, github), `url` |
| `training` | Entraînement | `format`, `generator` (ai ou local), `knowledge` (base ou base_general), `status` (en cours, terminé), `score`. Ses cibles passent par des relations `mentions` vers les compétences ou fiches visées. |

### 10.3 Genres de champ

**Définition d'un champ** : `{ key, label, kind, options?, unit?, min?, max?, required?, web_fillable? }`.

| Genre | Remarque |
|---|---|
| `text`, `long_text`, `number` | `number` accepte une unité facultative (bpm, kg…) et des bornes. |
| `rating20` | Note sur 20, affichable en étoiles (20 = 5 étoiles, avec des demi-étoiles). |
| `select`, `multi_select`, `status` | `status` est une liste ordonnée, utilisée par les vues en colonnes. |
| `date`, `duration`, `checkbox` | |
| `url`, `youtube`, `github_repo`, `notebook_link` | Liens spécialisés : métadonnées, horaires, icône. |
| `entry_ref` | Lien vers une fiche d'un type donné ; crée une relation. |
| `file` | Fichier joint. |
| `chords`, `strum` | Ajoutés à l'étape 6 (lot 2), puis remplacés par les blocs Notation et Grille (10.4), qui servent à tous les domaines. Ils ne sont plus proposés ; les valeurs déjà saisies restent et s'affichent en texte. |

`web_fillable` signifie que le champ peut être complété depuis le web (mode `web`) : une valeur publique, la même pour tout le monde (durée moyenne, prix, note de la presse), d’un genre qui tient en une valeur (texte court, nombre, note, choix, date, durée, lien). La source est alors enregistrée dans `fields._sources`, par clé : `{ url, date }`. La fiche l’affiche sous la valeur ; une valeur modifiée à la main la perd.

### 10.4 Blocs du contenu (Tiptap)

**Blocs de base** :
- paragraphes, titres, listes, cases à cocher, citations, encadrés, séparateurs ;
- code avec coloration, tableaux libres, images, fichiers ;
- mentions de fiches et de compétences (`@`).

**Blocs généraux.** Ils servent à tous les domaines. Le code ne connaît aucun domaine : c'est l'IA qui choisit les blocs d'un type et les règle (titre, colonnes, lignes, format), dans son modèle de fiche. Chaque bloc garde ses réglages et ce que l'utilisateur y a rempli.

| Bloc | Réglages (par l'IA ou dans l'éditeur de types) | Ce qu'on remplit | Exemples |
|---|---|---|---|
| **Tableau** | un titre, des colonnes (nom, genre : texte, nombre avec unité, case à cocher) | des lignes | ingrédients (quantité, unité, ingrédient) ; séries (exercice, séries, répétitions, charge) ; vocabulaire (mot, lecture, sens) |
| **Sections** | un titre, le nom de la ligne courte (« Accords », « Rythme »), le nom du texte (« Paroles », « Remarques »), des répétitions ou non, les sections de départ | des parties nommées | morceau (intro, couplet, refrain) ; recette (préparation, cuisson) ; plan d'un exposé |
| **Étapes** | un titre, des durées ou non | une liste ordonnée, cochable, avec une durée facultative (le total s'affiche) | recette ; échauffement ; marche à suivre dans UE5 |
| **Grille** | un titre, les lignes, le nombre de cases et leur regroupement (temps, jours), un son ou non | des cases cochées | rythme de batterie (grosse caisse, caisse claire, charleston) ; grattage (bas, haut) ; semaine d'entraînement (exercices × jours) |
| **Notation** | un titre, un format | un texte, affiché selon son format | partition (notation ABC) ; formule (KaTeX) ; schéma (Mermaid) ; accords en diagrammes (guitare, ukulélé, clavier) ; texte à chasse fixe (tablature, grille d'échecs) |

- **Écouter une grille** : quand une de ses lignes a un son, un bouton la joue en boucle, au tempo du bloc (un temps = un groupe de cases). Les sons sont génériques et synthétisés dans le navigateur, sans fichier : grave, claqué, aigu, note. Rien ne se joue tout seul. Les cases se cochent d'un clic dans la fiche ; le tempo se change dans la fenêtre du bloc.
- **Un lecteur de notation sert un format**, pas un domaine : la partition sert à la batterie (portée de percussion), au piano, au chant. Un format s'ajoute quand un besoin apparaît. Les lecteurs (partition, formule, schéma) ne se chargent qu'au premier bloc qui en a besoin.
- **Sobriété** (P11) : chaque bloc montre ce qu'il contient, avec une seule action (« Modifier », « Écouter ») ; les réglages et les détails (les diagrammes, par exemple) sont repliés.
- **Ajout à la main** : un seul menu « Ajouter un bloc » dans la barre du contenu, avec des réglages de départ que l'on change ensuite.
- **Texte** : chaque bloc donne son texte à la recherche, à la Mémoire et à l'export (Markdown lisible).
- Plus tard : tier list intégrée, dessin à main levée.

### 10.5 Recherche

- La colonne `search` (tsvector, configuration `french` avec `unaccent`) couvre `entries` (titre en poids A, champs texte en B, contenu en C), `file_pages` et `transcript_segments`, avec un index GIN.
- La fonction SQL `search_all(query, filters)` renvoie des résultats unifiés : fiches, pages de sources, segments de transcription.
- Recherche par le sens (étape 11) : chaque fiche, puis chaque page de source et moment de cours, a une empreinte de sens (embedding Gemini, pgvector). La Mémoire, Claude et l'écran de recherche mêlent les résultats par les mots et par le sens.

## 11. Architecture technique

```text
apps/web/              React + TypeScript + Vite (PWA)
workers/api/           Cloudflare Worker : IA (Gemini), YouTube, GitHub
workers/mcp/           Cloudflare Worker : serveur MCP + OAuth
packages/shared/       types, schémas zod, logique pure (niveaux, politique de validation, citations, correction locale)
supabase/migrations/   SQL : tables, RLS, fonctions (apply_proposals, search_all…)
docs/                  cette spec, decisions.md
```

| Couche | Choix |
|---|---|
| Interface | React, TypeScript strict, Vite, Tailwind CSS, shadcn/ui (Radix), lucide-react, Motion (animations), React Router |
| Données côté client | supabase-js, TanStack Query (données serveur), Zustand (état d'interface) |
| Éditeur | Tiptap, KaTeX, Mermaid, lowlight |
| Vues spéciales | dnd-kit (glisser-déposer, tier lists), React Flow (`@xyflow/react`, arbre de compétences), cmdk (palette Ctrl+K) |
| PWA | vite-plugin-pwa : app installable, sur PC comme sur téléphone |
| Base, comptes, fichiers | Supabase : Postgres, RLS, Auth. Connexion par un code à 6 chiffres envoyé par e-mail ; Google en option. Les fichiers joints sur Cloudflare R2 (bucket privé), par le Worker `api` (dans le Storage de Supabase jusqu’au 2026-12-29). |
| Logique serveur | Cloudflare Workers : `api` (vérifie le JWT Supabase, limite le débit par utilisateur, appelle Gemini) et `mcp` |
| Hébergement du front | Cloudflare (Pages, ou Workers avec assets statiques) |
| Tests | Vitest (logique, schémas, correction locale, prompts sur fixtures) et un test RLS à deux comptes ; Playwright plus tard |
| CI | GitHub Actions : lint, tests, build, déploiement ; migrations Supabase par la CLI |

Utiliser les versions stables actuelles au moment de l'installation.

**Configuration** :
- Côté client, uniquement `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publique par nature, protégée par la RLS) et `VITE_API_URL`.
- Tous les secrets (clé Gemini, clé de service Supabase, clé YouTube, jeton GitHub) vivent dans les secrets des Workers ou de GitHub Actions. **Jamais de secret dans une variable `VITE_`.**
- La configuration est validée au démarrage (zod).

**Limites gratuites à surveiller** :
- Supabase : 500 Mo de base. Un projet gratuit se met en pause après une semaine de trop faible activité. Il garde ses données, et se relance depuis le tableau de bord.
- Gemini : quotas par projet, consultables dans AI Studio.
- Cloudflare R2 : 10 Go de fichiers gratuits (le Storage de Supabase s’arrêtait à 1 Go), un million d’écritures et dix millions de lectures par mois. Au-delà de quelques Go, la sauvegarde dans un dépôt Git ne conviendra plus.

## 12. Sécurité et confidentialité

- La RLS est active sur toutes les tables, et vérifiée par un test automatique : un second compte ne voit ni ne modifie rien du premier.
- Aucun secret côté client. Le bundle de production est vérifié par une recherche de motifs de clés.
- Le Worker `api` exige un JWT Supabase, limite le CORS au domaine de l'app et limite le débit par utilisateur. L'en-tête Origin n'est pas une authentification.
- On n'envoie à l'IA que le nécessaire à la tâche. Pour l'API Gemini, depuis l'Espace économique européen, les conditions des services payants s'appliquent aussi à l'usage gratuit : Google n'utilise pas les données pour améliorer ses produits. Vérifié le 2026-12-13 dans les conditions de l'API Gemini, en vigueur depuis le 23 mars 2026. **À revérifier** si les conditions changent, et avant toute ouverture à d'autres utilisateurs.
- Pages publiques (plus tard) : servies par une fonction dédiée qui ne renvoie que les fiches marquées publiques, avec des champs filtrés.
- Ouverture à d'autres utilisateurs (plus tard) :
  - le quota Gemini gratuit est partagé par projet : il faudra une clé par utilisateur ou un forfait payant ;
  - les conditions de l'API Gemini imposent les services payants pour mettre une app à disposition d'utilisateurs de l'EEE, de la Suisse ou du Royaume-Uni : le niveau gratuit ne vaut que pour l'usage personnel ;
  - il faudra respecter le RGPD : politique de confidentialité, export et suppression du compte.
- Version 1 : supprimer ses Workers (proxy IA et proxy GitHub) dès l'étape 0. Le mot de passe d'édition de la v1 est lisible dans son bundle public, et son proxy IA n'est pas authentifié.

## 13. Sauvegardes, export, historique

**Pourquoi** :
- Supabase ne sauvegarde automatiquement que les projets payants, et recommande aux projets gratuits d'exporter régulièrement leurs données hors de Supabase.
- Une IA modifie les fiches et le code est écrit par IA : un bug peut abîmer des données.
- Un format lisible sans l'app garantit l'indépendance.

| Mécanisme | Détail |
|---|---|
| Historique | Chaque modification d'une fiche crée une version (déclencheur SQL), restaurable en un clic. Corbeille de 30 jours. |
| Export à la demande | Bouton « Tout exporter » : un ZIP avec `data.json` (tout), `fiches/<espace>/<titre>.md` (Markdown, champs dans l'en-tête YAML), `journal/` (les séances, et un fichier par année avec la note et le mot de chaque journée) et les fichiers joints. |
| Sauvegarde quotidienne | Un workflow GitHub Actions planifié chaque jour (chaque semaine jusqu'au 2026-12-29), dans un dépôt privé dédié : `supabase db dump` (schéma et données), export Markdown, copie des fichiers joints (lus sur R2 avec un jeton en lecture seule ; absents d'un dump de base), puis commit. L'historique Git garde chaque jour. Une sauvegarde est aussi lancée avant chaque mise en ligne qui modifie la base. Secrets : la chaîne de connexion de la base (pooler de sessions : les runners n'ont pas d'IPv6) et une clé secrète. Détails dans `decisions.md` (lot 7 de l'étape 1). |
| Restauration | Procédure écrite dans `docs/restauration.md` et testée une fois (2026-12-14). |

## 14. Feuille de route

Chaque étape livre quelque chose d'utilisable. Une étape est finie quand ses critères sont remplis. Le découpage en lots et l'avancement sont suivis dans `plan.md`.

### Étape 0 — Fondations

- Archiver la v1 dans une branche `v1`, puis vider `main` en gardant `docs/`. Les 140 fiches de test partent avec la v1.
- Supprimer les Workers v1, avec le propriétaire du projet.
- Monorepo (partie 11), TypeScript strict, lint, Vitest, CI.
- Projet Supabase, premières migrations (tables de l'étape 1, RLS), connexion par code e-mail.
- Squelette d'interface en thème sombre : connexion, barre latérale (Aujourd'hui, Journal, espaces, Chercher), pages vides.
- Worker `api` : squelette authentifié et appel Gemini de test.
- Déploiement automatique sur Cloudflare.

**Fini quand** :
- on se connecte sur l'URL de production depuis le PC fixe et le portable ;
- un second compte de test ne voit rien du premier ;
- aucun secret n'apparaît dans le bundle.

### Étape 1 — Le moteur

- Espaces ; éditeur de types et de champs ; fiches en blocs (10.4, hors blocs spéciaux) ; appartenance à plusieurs espaces ; relations (trois genres) et liens entrants.
- Vues tableau et galerie (tri, filtre, regroupement).
- Recherche plein texte et palette Ctrl+K.
- Fichiers PDF et TXT, avec extraction page par page. Liens YouTube et repos GitHub, avec leurs métadonnées.
- Historique des versions et corbeille.
- Export ZIP et sauvegarde hebdomadaire.
- PWA installable.

**Fini quand** :
- les notes UE5, les morceaux et les jeux se rangent à la main ;
- n'importe quelle fiche se retrouve en moins de 5 secondes ;
- une sauvegarde hebdomadaire a tourné.

### Étape 2 — Capture et Bibliothécaire

- Zone « Qu'as-tu fait ? » sur « Aujourd'hui » et raccourci clavier, séances et Journal, Bibliothécaire (8.5), propositions cochées par défaut (6.1), « À ranger », politique de validation.
- Brut + propre, profil IA, création guidée d'espace (6.2), Étoffer (champs vides et liens, depuis la base).
- Journal de consommation IA.

**Fini quand** :
- la capture A1 produit les propositions attendues ;
- avec un quota épuisé, la capture reste dans « À ranger ».

### Étape 3 — Compétences

- Compétences, choses à savoir, niveaux et suggestion, preuves, prérequis.
- Arbre (React Flow) et chemin, compétences partagées entre espaces, objectifs.
- Parcours proposé par l'IA (mode `base_general`), preuves proposées par le Bibliothécaire.
- Panneau de compétence (6.4) et prochaine étape (6.7), dans le panneau et sur « Aujourd'hui ».

**Fini quand** :
- l'arbre de japonais A2 se crée et s'affiche ;
- une séance coche une chose à savoir après validation ;
- « Aujourd'hui » propose une idée tirée de la règle 6.7, et « Autre idée » en donne une autre.

### Étape 4 — Mémoire et connecteur

- Barre de questions avec sources (8.6).
- PPTX, transcription des MP4, lecture des repos.
- Connecteur MCP et OAuth (partie 9). Dès cette étape, Claude peut aussi proposer des exercices à la volée à partir de la base.
- Pont vers Gemini Notebook (8.9).

**Fini quand** :
- depuis l'application Claude, une séance racontée est rangée dans DamdiPedia après confirmation ;
- « Qu'est-ce que je n'ai pas encore vu en katakana ? » obtient une réponse juste, avec ses sources ;
- un cours MP4 d'une heure est transcrit avec ses horaires.

### Étape 5 — Entraînement

- « S'entraîner » (6.6) depuis les compétences, les fiches et les prochaines étapes ; formats d'entraînement par espace.
- Génération en mode `base` ou `base_general`, et exercices générés sans IA quand c'est possible.
- Correction locale, par l'IA et sur photo ; auto-évaluation des défis pratiques.
- Entraînements à partir d'exercices importés en PDF.
- Bilans (séance automatique, propositions de preuves et de cases cochées, puis une idée pour la suite) ; les entraînements passés apparaissent dans le Journal.

**Fini quand** (exemples de l'annexe A7) :
- un entraînement de reconnaissance de katakana est généré et corrigé sans aucun appel IA ;
- « 10 phrases à traduire » est généré en mode `base` à partir des seules leçons vues, avec des citations, et une photo de réponses manuscrites est corrigée ;
- un défi de guitare auto-évalué devient une preuve pour « Changements d'accords » après validation.

### Étape 6 — Vues et blocs spéciaux

- Tier lists : plusieurs, paliers S/A/B/C/D modifiables, glisser-déposer.
- Vue en colonnes, frise, calendrier, tableaux de bord à widgets (global et par espace).
- Modèles de fiche et blocs généraux (10.4) : tableau, sections, étapes, grille (avec un son), notation (partition, formule, schéma, accords en diagrammes, texte à chasse fixe), proposés et réglés par la création guidée pour n'importe quel domaine.
- Grille des choses à savoir courtes (les kana, des accords, des notes), import de playlist YouTube.
- Complétion web des jeux (durée moyenne, prix, note globale, avec sources), note /20 en étoiles.

**Fini quand** :
- la création guidée d'un espace Guitare donne un type Morceau dont la fiche Wonderwall (A3) est complète et lisible, et celle d'un autre domaine (A8, une recette par exemple) donne des blocs adaptés, sans rien construire à la main ;
- une tier list de jeux Switch 2 se réordonne à la souris.

### Étape 7 — Actions perso et automatisations

- Actions IA perso, et actions fournies (Résumer, Fiche de révision).
- Automatisations, si un besoin est apparu : apparu (une compétence commencée passe « En cours »), elles sont faites au lot 4.

**Fini quand** : critères définis au début de l'étape, selon les besoins apparus à l'usage.

### Étape 8 — Téléphone

Ajoutée le 2026-12-24, choisie par l'utilisateur une fois la feuille de route finie. Le PC reste l'appareil principal.

- Une barre en bas avec un + central pour raconter une séance, des fenêtres qui montent du bas, l'encoche respectée (lot 1).
- Des écrans resserrés : tableaux en liste, colonnes qui défilent, « Déplacer vers… » au doigt (lot 2).
- Partager vers DamdiPedia depuis une autre app, sur Android (lot 3).

**Fini quand** : raconter une séance, ouvrir une fiche, cocher une chose à savoir et ranger une fiche dans une colonne se font au pouce, sans zoomer ni viser.

### Étape 9 — Hors ligne

Ajoutée le 2026-12-25, choisie par l'utilisateur après l'étape 8.

- Raconter une séance sans réseau : le récit attend sur l'appareil, part tout seul au retour du réseau et se range comme d'habitude (lot 1).
- L'app installée s'ouvre sans réseau sur le compte connecté.
- Lire sans réseau ce qui a déjà été ouvert sur l'appareil : fiches, espaces, compétences, séances (lot 2).

**Fini quand** : un récit tapé en mode avion arrive dans « À ranger » (rangé par l'IA si demandé) dès que le réseau revient, sans rien refaire, et une seule fois.

### Étape 10 — Repos GitHub privés

Ajoutée le 2026-12-28, choisie par l'utilisateur après l'étape 9.

- Un jeton GitHub en lecture seule (jeton à granularité fine, « Contents : read »), créé sur GitHub depuis un formulaire prérempli et collé dans Réglages. Le Worker le vérifie et le garde chiffré ; l'app n'en montre que le compte et la date de fin.
- Avec lui, les repos privés se lisent comme les publics : détails, README, arborescence, et fichiers à la demande pour la Mémoire et Claude.

**Fini quand** : un repo privé collé dans un champ « Repo GitHub » montre ses détails (« privé »), et la Mémoire répond à une question sur son code en citant la fiche.

### Étape 11 — Recherche par le sens

Ajoutée le 2026-12-29, choisie par l'utilisateur après l'étape 10.

- Les fiches (lot 1), puis les pages des sources et les moments des cours enregistrés (lot 2), sont trouvées par ce qu'elles veulent dire, pas seulement par leurs mots : empreinte de sens `gemini-embedding-2` (gratuite), rangée dans la base (pgvector), relue quand le texte change.
- La Mémoire et Claude cherchent par les mots et par le sens à la fois ; l'écran de recherche ajoute « Proches par le sens » sous ses résultats. La palette Ctrl+K reste par les mots.
- Sans Gemini (quota, panne), la recherche par les mots reste seule.

**Fini quand** : une question à la Mémoire posée avec d'autres mots que ceux d'une fiche (« comment régler la caméra qui suit mon personnage » pour une fiche « Spring Arm ») trouve la fiche et la cite.

### Étape 12 — Photos et fichiers dans un récit

Ajoutée le 2026-12-29, choisie par l'utilisateur après l'étape 11.

- Joindre des photos et des fichiers à ce qu'on raconte (6.1) : gardés avec le récit, puis avec sa séance ; le Bibliothécaire lit les photos (lot 1).
- Partager une photo ou un fichier vers DamdiPedia depuis une autre app, sur Android (lot 2).

**Fini quand** : la photo d'une page de cahier, envoyée seule depuis le téléphone, devient une séance du bon espace dont le résumé dit ce que la page montre, la photo visible dans le Journal ; « Annuler » la rend au récit, sans rien perdre.

### Étape 13 — Modifier sans réseau

Ajoutée le 2026-12-30, choisie par l'utilisateur après l'étape 12. L'étape 9 laissait la lecture et le récit sans réseau ; les modifications restaient « pour plus tard », deux appareils pouvant changer la même fiche.

- Une fiche déjà ouverte sur l'appareil se modifie sans réseau : titre, champs, texte et blocs. Les changements attendent sur l'appareil et partent au retour du réseau ; un champ changé ailleurs entre-temps garde sa valeur, et ce que la version faite sans réseau remplace reste dans l'historique de la fiche, ce que l'app dit (lot 1).
- Sans réseau aussi : cocher une chose à savoir, changer le niveau d'une compétence, marquer une leçon vue, déplacer une carte dans des colonnes ou une tier list. Le geste se voit tout de suite dans toute l'app, part au retour du réseau, et compte pour le jour où il a été fait (lot 2). « Sans réseau » vaut aussi pour un réseau qui ne répond pas (Wi-Fi sans Internet, train) : l'app s'en rend compte et garde à l'écran ce que l'appareil connaît.
- Créer une fiche sans réseau, dans un espace déjà ouvert (lot 3).

**Fini quand** : dans le train, la fiche d'une leçon complétée et trois kana cochés au téléphone arrivent sur le PC au retour du réseau, sans rien perdre de ce qui avait changé sur le PC entre-temps.

### Étape 14 — Le calendrier de tes journées

Demandée par l'utilisateur le 2026-12-31, pendant ses tests des lots en attente ; passée avant les lots 2 et 3 de l'étape 13.

- L'écran « Calendrier » : un mois et, pour chaque jour, ses séances, ses avancées, une note sur 5 étoiles et un mot (6.8, lot 1).
- L'année en un écran, ses jours colorés par leur note, et son récap : le temps par espace, ce qui a progressé, les meilleures journées. Claude et la Mémoire lisent aussi les journées (« Raconte-moi mon mois de décembre ») (lot 2).

**Fini quand** : sans rien saisir d'autre que ses séances, on retrouve pour n'importe quel jour ce qu'on y a fait et ce qui a avancé, et l'année se lit en un écran.

### Étape 15 — Les objectifs d'une année

Demandée par l'utilisateur le 2027-01-01 : « pour une année rentrer des objectifs divers que j'essaierai de respecter […] juste histoire d'avoir comme une idée de fil conducteur ».

- Dans l'année du calendrier, ce qu'on aimerait y faire : écrire, cocher, passer à l'année suivante, reprendre de l'an dernier (6.9, lot 1). Claude et la Mémoire les lisent (« Où en sont mes objectifs de 2027 ? »).
- Après le premier essai, demandés par l'utilisateur : un objectif écrit avant son espace et qui le rejoint à sa création, les objectifs en petit dans les espaces, et un petit rappel sur « Aujourd'hui » (6.2, 6.9 et 7, plan, ligne 67).
- À décider avec l'utilisateur, une fois les premiers objectifs écrits : une séance racontée qui fait avancer un objectif (le Bibliothécaire propose de la relier, puis « atteint ») ; un objectif comme « Une idée pour la suite » (6.7) ; dicter ses envies à Claude, qui propose les objectifs.

**Fini quand** : ses objectifs de l'année s'écrivent en deux minutes, se retrouvent à côté de ce qui a été fait, et rien ne reproche ceux qui attendent.

## 15. Hors périmètre

| Élément | Décision |
|---|---|
| Notifications, rappels, séries, badges, ligues | Jamais |
| Entraînements programmés ou réclamés par l'app | Jamais : l'entraînement reste à la demande |
| Révision espacée | Non prévue : Duolingo couvre le vocabulaire et la reconnaissance des caractères |
| Révisions et examens blancs sur documents de cours dans l'app | Non : Gemini Notebook s'en charge (décidé) |
| Optimisation pour téléphone | Faite à l'étape 8 (ajoutée le 2026-12-24) |
| Hors ligne (capture et édition) | Capture et lecture faites à l'étape 9 (ajoutée le 2026-12-25), édition à l'étape 13 (ajoutée le 2026-12-30) |
| Saisie vocale dans l'app | Non (gadget) ; possible en passant par Claude |
| Lecture des vidéos dans l'app | Non : lien YouTube ou lecteur local |
| Fichiers Guitar Pro | Non : tablatures en texte |
| Recherche sémantique (pgvector) | Faite à l'étape 11 (ajoutée le 2026-12-29) |
| Repos GitHub privés | Faits à l'étape 10 (ajoutée le 2026-12-28) |
| Personnalisation de l'apparence (thème clair, couleurs), plugins | Non : thème sombre uniquement |
| Ton de l'IA différent par espace | Non |
| Comptes pour d'autres personnes, pages publiques | Plus tard ; le modèle de données le permet dès le départ |
| Application mobile native | Non (PWA) |

## 16. Questions ouvertes

1. Style visuel : deuxième maquette PC (thème sombre, écrans guidés) à valider.
2. Quotas gratuits réels de Gemini 4 Hydrogen, et choix du modèle de transcription.
3. Fiabilité de la correction de kana manuscrits sur photo : à tester tôt.
4. Prise en charge des URL YouTube par l'API Gemini.
5. Formats de source acceptés par Gemini Notebook, pour l'export : réglé, le Markdown est accepté (2026-12-21).
6. Widgets du tableau de bord global : réglé (2026-12-24), voir 7.1.

## Annexe A — Exemples de référence

### A1. Capture de séance (guitare)

> « Séance de 45 min. J'ai enfin Wonderwall en entier : capo 2, grattage ↓ ↓↑ ↑↓↑ à 87 bpm. Je bloque encore sur le passage Em7 → G. Un pote m'a conseillé Hotel California. »

Propositions attendues, si l'espace Guitare, le type Morceau, la fiche Wonderwall et la compétence « Changements d'accords » existent :

| Opération | Contenu | Validation |
|---|---|---|
| Créer une séance | Guitare, 45 min, résumé propre, texte brut conservé | Automatique |
| Modifier Wonderwall | statut → Appris ; capo → 2 ; grattage → ↓ ↓↑ ↑↓↑ ; BPM → 87 | À valider, avec les différences |
| Ajouter une preuve | séance → « Changements d'accords », avec la note « difficulté sur Em7 → G » | À valider |
| Créer une fiche | Morceau « Hotel California » : statut À apprendre, origine : conseil d'un ami | À valider |
| Relier | la séance mentionne Wonderwall et Hotel California | À valider (regroupé) |

Si l'une de ces fiches n'existe pas, l'IA propose de la créer, sans jamais faire comme si elle existait.

### A2. Espace Japonais : compétences (état en décembre 2026)

```text
Japonais
├─ Kana
│  ├─ Hiragana ...... présentation ✓
│  ├─ Katakana ...... présentation ✓ · règles de katakanisation ✗ · noms propres étrangers ✗
│  └─ Allongements ✗ · Combinaisons ✗
├─ Kanji ............ présentation ✓ · les deux lectures ✗
└─ Bases ............ romaji ✓ · arabiasuji ✓ · accents ✓ · la pause ✓
```

- Les choses à savoir de « Hiragana » et de « Katakana » s'affichent en grille, une case par caractère, cochée d'un clic : c'est l'affichage de toute compétence dont les choses à savoir sont courtes (et un choix offert à toute compétence qui en a au moins 4), pas un écran propre aux kana.
- Les leçons de la playlist « Cours de japonais ! » sont des fiches « Leçon vidéo » qui servent de preuves.
- L'utilisateur suit aussi Duolingo chaque jour, en dehors de l'app.

### A3. Fiche Morceau « Wonderwall »

| Champ | Valeur |
|---|---|
| statut (`status`) | Appris |
| capo (`number`, 0-12) | 2 |
| BPM (`number`, bpm) | 87 |
| tutoriel (`youtube` ou `url`) | lien |
| chanté (`checkbox`) | oui ou non |

Modèle de fiche du type Morceau, proposé par la création guidée d'un espace Guitare :
- **Notation « Accords »**, format accords pour guitare : Em7, G, Dsus4, A7sus4, Cadd9, avec leurs diagrammes repliés ;
- **Grille « Grattage »** : lignes « Bas » et « Haut », 8 cases par mesure, avec un son ;
- **Sections « Structure »** : ligne courte « Accords », texte « Paroles », avec répétitions ; au départ intro, couplet, pré-refrain, refrain ;
- **Notation « Tablature »**, format texte à chasse fixe, si besoin.

Le même mécanisme sert ailleurs (A8).

### A4. Type Jeu

**Champs** :
- statut : Backlog, En cours, Fini, Abandonné ;
- 100 % (`checkbox`) ;
- plateforme : Switch 2, PC ;
- note (`rating20`) ;
- avis (`long_text`) ;
- date de fin ;
- temps de jeu personnel ;
- image de couverture (ajoutée à la main) ;
- durée moyenne, prix moyen et note globale (`web_fillable`, avec sources).

**Vues** :
- galerie de couvertures ;
- colonnes par statut ;
- plusieurs tier lists (par exemple « Switch 2 » et « Tous les temps »).

### A5. UE5 et développement de jeux

```text
Développement de jeux             Unreal Engine 5
├─ Organisation / production
├─ Game design ────────────────► Blueprints
├─ Level design ───────────────► Outils de niveau
├─ Sound design ───────────────► Audio (MetaSounds)
├─ Animation ──────────────────► Animation Blueprints, Control Rig
└─ Textures ───────────────────► Matériaux
```

- Ce sont deux espaces distincts, dont les compétences sont reliées.
- Un « Projet de jeu » est une fiche qui appartient aux deux espaces et se relie aux compétences qu'il mobilise.
- Les repos GitHub et les vidéos de tutoriels sont des sources rattachées aux notes.

### A6. Actions IA perso (exemples)

| Sur | Nom | Consigne | Mode |
|---|---|---|---|
| Leçon de japonais | Fiche mémo | « Résume cette leçon en une page, avec 5 exemples tirés de mes fiches. » | `base` |
| Jeu | Comparer à mes favoris | « Compare ce jeu à ceux que j'ai notés 16 ou plus : points communs et différences. » | `base` |
| Note UE5 | Exemple en Blueprints | « Explique cette notion avec un exemple concret en Blueprints. » | `base_general` |
| Espace | Bilan du mois | « Résume ce que j'ai fait ce mois-ci dans cet espace et ce qui a progressé. » | `base` |

### A7. Entraînements de référence

| Thème | Demande | Format | Génération | Correction | Bilan proposé |
|---|---|---|---|---|---|
| Japonais | « 10 katakana à reconnaître » | Reconnaissance (katakana → romaji) | Sans IA, à partir des choses à savoir de « Katakana » | Locale | Cocher les caractères réussis |
| Japonais | « 10 phrases à traduire » | Traduction, réponses manuscrites | `base` : leçons vues uniquement | IA, sur photo, avec citations des leçons | Preuves pour les notions concernées |
| Guitare | « Travailler Em7 → G » | Défi pratique : enchaîner Em7 → G 20 fois sans s'arrêter, à 70, puis 80, puis 87 bpm | `base_general` | Auto-évaluation | Preuve pour « Changements d'accords » |
| UE5 | « Un défi sur les Timelines » | Défi pratique : une porte qui s'ouvre quand le joueur approche (Trigger Box + Timeline) | `base_general` | Auto-évaluation, avec capture d'écran | Preuve pour « Blueprints » |

### A8. Modèles de fiche d'autres domaines

Exemples de ce que la création guidée propose, avec les mêmes blocs :

| Espace | Type | Modèle de fiche |
|---|---|---|
| Batterie | Morceau | Grille « Rythme » (grosse caisse, caisse claire, charleston, 16 cases, avec un son) ; Sections « Structure » (ligne « Rythme », texte « Remarques ») ; Notation « Partition » (ABC, portée de percussion) |
| Cuisine | Recette | Tableau « Ingrédients » (quantité, unité, ingrédient) ; Étapes « Préparation » (avec durées) |
| Salle de sport | Séance type | Tableau « Exercices » (exercice, séries, répétitions, charge en kg) ; Grille « Semaine » (exercices × jours) |
| Japonais | Leçon | Tableau « Vocabulaire » (mot, lecture, sens) ; Notation « Exemples » (texte) |
| École | Cours | Sections « Plan » ; Notation « Formules » (KaTeX) ; Notation « Schéma » (Mermaid) |

## Annexe B — Leçons de la v1

| Ce qui s'est passé en v1 | Règle pour la v2 |
|---|---|
| Le mot de passe d'édition (`VITE_EDIT_PASSWORD`) était compilé en clair dans le bundle public, et le proxy GitHub acceptait toute écriture ou suppression qui le fournissait. | Aucun secret côté client, et une vraie authentification. |
| Le proxy IA ne vérifiait que l'en-tête Origin, falsifiable, sans limite de débit : n'importe qui pouvait consommer le quota. | JWT obligatoire et limite par utilisateur. |
| Le contenu vivait dans le dépôt de code : chaque modification produisait un commit et un redéploiement. | Le contenu vit dans une base de données. |
| Le stockage reposait sur localStorage, limité à quelques Mo et sans médias. | Supabase, pour la base et les fichiers. |
| Neuf catégories IT étaient codées en dur. | Page blanche, avec des types définis par l'utilisateur. |
| La CI ne passait pas `VITE_AI_MODEL` : en production, l'app envoyait un modèle Claude au proxy Gemini. | Configuration validée au démarrage, sans repli silencieux. |
| Les fonctions de suivi (révision espacée, quiz) n'ont jamais servi. | Avancer par petites étapes utilisables, validées à l'usage avant d'ajouter la suite. |
