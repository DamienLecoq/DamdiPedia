# Décisions

Choix faits pendant le développement sur des points que la spec ne tranche pas (voir `spec-v2.md`, consignes). Une entrée par décision : date, décision, raison.

## 2026-12-12 — Étape 0 (fondations)

### Outillage

- **Monorepo en workspaces npm**, sans pnpm. npm est fourni avec Node : rien de plus à installer, sur le PC comme en CI.
- **TypeScript 6.0, pas 7.0.** typescript-eslint 8.75 exige une version inférieure à 6.1. On passera à 7 quand le linter le permettra.
- **Config Supabase en `supabase/config.jsonc`.** La CLI v3 ne génère plus de `config.toml`.

### Hébergement et déploiement

- **Le front est un Worker d'assets statiques** (`damdipedia-web`, mode SPA), pas Cloudflare Pages ni GitHub Pages. Même plateforme et même jeton que le Worker `api`.
- **Tout se déploie depuis la CI**, après les vérifications et les tests RLS. Le déploiement reste coupé tant que la variable GitHub `DEPLOY_ENABLED` ne vaut pas `true`. Un push ne casse donc rien tant que les comptes ne sont pas créés.
- **Les URL sont dérivées** de `SUPABASE_PROJECT_REF` et `WORKERS_SUBDOMAIN`. Deux valeurs à saisir au lieu de quatre, et moins de risque de faute de frappe.
- **La clé Gemini passe par `--secrets-file`.** Le fichier contient une référence à la variable d'environnement, jamais la valeur. La clé est publiée en même temps que le code du Worker.
- **Le bundle est vérifié avant chaque déploiement** : motifs de secrets connus, plus les vraies valeurs des secrets de la CI.

### Authentification

- **Connexion par code à 6 chiffres, sans lien.** Le code marche d'un appareil à l'autre et ne peut pas être consommé par l'analyseur de liens d'une messagerie.
- **Inscriptions fermées.** Les comptes sont créés dans le tableau de bord Supabase, et l'app demande un code avec `shouldCreateUser: false`.
- **E-mails envoyés par un SMTP personnel (Gmail).** C'est obligatoire : sans SMTP à soi, un projet gratuit créé après juin 2026 n'envoie qu'aux membres de l'équipe, 2 e-mails par heure, et ne permet pas de modifier les modèles d'e-mail.
- **Clé Supabase « publishable » (`sb_publishable_…`).** Les clés anon et service_role sont retirées fin 2026. Les variables s'appellent `SUPABASE_PUBLISHABLE_KEY`.
- **Le Worker vérifie le jeton avec `supabase.auth.getClaims()`.** Avec les clés de signature asymétriques, la vérification est locale (JWKS mises en cache). Le Worker exige aussi `role = authenticated`, un `sub`, et un `iss` égal à l'URL d'auth du projet.

### Base de données

- **Isolement à deux niveaux.**
  - Chaque table a la RLS `owner_id = (select auth.uid())`.
  - Les clés étrangères sont composites, `(id, owner_id)`, y compris sur les tables de liaison, qui ont donc aussi un `owner_id`. Une ligne ne peut pas pointer vers celle d'un autre compte, même si le code se trompe.
- **Droits explicites.** `authenticated` reçoit, table par table, les droits dont il a besoin. `anon` n'a rien. Supabase peut ne plus exposer automatiquement les nouvelles tables.
- **Les types système** (Séance, Compétence, Objectif, Source, Entraînement) sont créés à l'inscription par un trigger. On peut modifier leurs champs, pas les supprimer.
- **Les options des champs ont la forme `{value, label}`.** La valeur reste stable, le libellé peut changer.
- **États d'extraction des fichiers** : `pending`, `done`, `failed`, `skipped`.
- **Recherche plein texte** avec la configuration `public.french_unaccent` (français, sans accents). Les colonnes `tsvector` sont générées. Les sources d'un champ (`fields._sources`) ne sont pas indexées.

### API et IA

- **Limite IA de 20 requêtes par minute et par utilisateur**, avec le Rate Limiting des Workers. Le comptage est approximatif, par point de présence : ça suffit pour protéger le quota d'un usage personnel. Le plan gratuit l'accepte : le premier déploiement (2026-12-13) est passé avec ce binding.
- **Le modèle Gemini vient de la configuration** (`GEMINI_MODEL`), sans valeur par défaut. Une configuration manquante renvoie une erreur qui nomme les variables, jamais leurs valeurs.

### Interface

- **Polices auto-hébergées** (Fontsource : Nunito et Noto Sans JP). Aucun appel à Google Fonts.
- **Conventions shadcn/ui** : variables CSS, `cn`, variantes cva. Les composants Button et Input sont écrits à la main ; les suivants viendront de shadcn quand il le faudra.

## 2026-12-13 — Comptes créés avant la migration

- **La migration initialise aussi les comptes qui existent déjà.** Les comptes sont créés dans le tableau de bord, parfois avant le premier déploiement. Le trigger ne voit alors pas leur création. La fonction `bootstrap_account` (profil, réglages, cinq types système) sert donc au trigger et à un rattrapage à la fin de la migration. Elle est interdite aux comptes eux-mêmes, et un test le vérifie.

## 2026-12-13 — Jetons de la CI

- **Les migrations passent par un jeton Supabase limité au projet, sans le mot de passe de la base.** Le jeton n'a que les permissions de `link` et `db push` (voir `setup.md`, 1.7) et expire au bout d'un an. Le mot de passe, lui, ignore les permissions du jeton et n'expire pas : il ne va pas dans GitHub.
- **Cloudflare : un jeton de compte (`cfat_`), pas un jeton personnel.** Cloudflare le recommande pour la CI. Il a le modèle « Edit Cloudflare Workers », aucun filtre d'adresse IP (les machines de GitHub en changent), et il expire au bout d'un an.

## 2026-12-13 — Passage à Node 26

- **Node 26 (LTS actuelle) sur le PC et en CI** (`.nvmrc`), **22.22 au minimum** (`engines`, exigé par react-router 8). Node 22 n'est plus maintenu après le 30 avril 2027 : autant ne mettre à jour qu'une fois.
- **Scripts d'installation d'esbuild et de workerd refusés** (`allowScripts` dans `package.json`). npm 11 bloque par défaut les scripts d'installation des dépendances. Ces deux-là n'ajoutent rien : leurs binaires arrivent par des paquets propres à chaque plateforme. Aucun code de dépendance ne s'exécute donc pendant l'installation.
- **Le fichier de verrouillage a été réparé avec `npm audit fix`.** Un Vite 5 et un esbuild 0.21 traînaient à côté du Vite 8, avec 5 vulnérabilités d'outils de développement. Il ne reste qu'un Vite 8, sans vulnérabilité, et les binaires Linux dont la CI a besoin sont bien enregistrés.

## 2026-12-13 — Une seule copie de React

Le premier déploiement plantait juste après la connexion (erreur React 525). Le fichier de verrouillage gardait un React 18 à la racine du monorepo pour lucide-react, alors que l'app utilise React 19. Les icônes étaient donc créées par React 18 et refusées par React 19.

- **`npm dedupe`** : il ne reste qu'un React 19.
- **`resolve.dedupe` dans la config Vite** : le bundle ne prend qu'une copie de React, même si npm en installe une seconde ailleurs.
- **Un test affiche chaque écran** (`apps/web/test/screens.test.tsx`), connecté ou non, comme le fait le navigateur. Sur l'ancien arbre de dépendances, il échoue sur les 4 écrans connectés.

## 2026-12-13 — Étape 1, lot 1 : espaces, types et fiches

### Données

- **Une fiche garde toujours au moins un espace.** Deux fonctions SQL, `create_entry` et `set_entry_spaces`, écrivent la fiche et ses espaces dans une seule transaction, avec les droits de l'appelant (RLS comprise). Un trigger de contrainte différé, vérifié au commit, tient la règle pour tous les autres chemins : supprimer un espace, retirer un lien. Ces erreurs portent l'indice `needs_a_space`, ce qui permet à l'app de les distinguer des autres violations de contrainte (un nom vide, par exemple).
- **Un espace ne se supprime que si chacune de ses fiches est aussi rangée ailleurs**, corbeille comprise. Sinon, on l'archive : il quitte la barre latérale et ses fiches restent intactes.
- **Un type utilisé dans un espace y devient proposé** (`type_spaces`) : il apparaît en premier quand on crée une fiche dans cet espace. Les réglages de l'espace permettent d'ajuster la liste.
- **Un type ne se supprime que si aucune fiche ne l'utilise**, corbeille comprise (clé étrangère `on delete restrict`). Les types système restent masqués dans les listes et les choix de type jusqu'à l'arrivée de leurs écrans (spec 14).
- **Un champ garde sa clé et son genre une fois créé.** Le renommer ne touche pas aux valeurs. Le supprimer non plus : les valeurs restent dans les fiches, sans s'afficher.
- **La corbeille est une date (`deleted_at`).** Une fiche mise à la corbeille quitte les listes mais reste lisible. L'écran Corbeille, pour la restaurer, arrive avec le lot 6 (historique et corbeille).
- **Les types TypeScript de la base sont générés** (`npm run db:types`) et versionnés. La CI échoue s'ils ne sont plus à jour.

### Interface

- **La page d'un espace liste ses fiches**, les plus récentes d'abord, en attendant les compétences et la progression des étapes suivantes.
- **Les fiches s'enregistrent toutes seules, les types avec un bouton.** Une fiche s'écrit au fil de l'eau : chaque changement part 600 ms après le dernier, un envoi à la fois. Un échec est retenté au bout de 4 s, et quitter l'écran envoie ce qui reste. Un type change la forme de toutes ses fiches : on l'enregistre volontairement, et quitter avec des changements non enregistrés demande confirmation.
- **Une valeur hors limites est enregistrée et signalée en ambre.** Rien ne bloque la saisie, puisque l'enregistrement est automatique. Un texte qui n'est pas un nombre, lui, n'est pas enregistré tant qu'il n'est pas corrigé.
- **Listes déroulantes natives** (`<select>`) pour les choix uniques et les genres de champ : accessibles, adaptées au mobile, sans code en plus.
- **Les textes de l'interface sont regroupés** dans `apps/web/src/texts/`, par écran (spec 4).
- **L'éditeur de contenu (Tiptap) est chargé à la demande**, avec la coloration du code (lowlight, jeu de langages `common`). Il pèse environ 206 Ko compressés, que seules les pages de fiche chargent. Le reste de l'app passe de 193 à 261 Ko compressés depuis l'étape 0 (React Query, menus et dialogues Radix, nouveaux écrans).
- **Un contenu que l'éditeur ne sait pas lire n'est pas ouvert.** C'est le cas d'un bloc écrit par une version plus récente, ouverte dans un vieil onglet. Tiptap le remplacerait par un document vide et la première frappe l'écraserait. Un message invite plutôt à recharger la page.
- **Sur téléphone, une barre en haut remplace la barre latérale.** En dessous de 768 px de large, son bouton Menu fait glisser la même navigation depuis la gauche ; aller sur une page la referme. C'est l'affichage adaptable que la spec demande dès maintenant pour un usage d'appoint (spec 4), et qui manquait à l'étape 0. La barre du bas avec un « + » central (spec 7) attend l'optimisation pour téléphone, prévue plus tard (spec 15).
- **shadcn/ui : le paquet npm `cn` n'est pas utilisé.** La CLI de shadcn l'ajoute désormais, mais la fonction `cn` reste dans `@/lib/utils`. La CLI a aussi besoin des `paths` de `apps/web/tsconfig.json` pour écrire au bon endroit.

### Tests

- **Les écrans sont testés sur un dépôt en mémoire** (`memory-repo.ts`), qui reproduit les règles de la base : pas de réseau, des tests rapides et déterministes.
- **Une même suite « contrat » tourne sur le dépôt en mémoire et sur le vrai Supabase** (`apps/web/test/repo-contract.ts`). La version Supabase tourne dans le job Database de la CI, contre une pile locale (base, connexion, API REST), avec des comptes créés puis supprimés à chaque test. Les écrans sont donc testés sur le même comportement que l'app en production.

## 2026-12-13 — L'étape 2 commence avant la fin de l'étape 1

- **À la demande de l'utilisateur, l'étape 2 (capture et Bibliothécaire) passe juste après le lot 1 de l'étape 1.** Saisir chaque fiche à la main est trop lourd, et c'est l'étape 2 qui automatise le rangement. Elle se fait en 4 lots :
  1. la capture, les séances, le Journal et « À ranger », avec un rangement à la main ;
  2. le Bibliothécaire : propositions de l'IA cochées par défaut, validation, annulation ;
  3. la création guidée d'un espace ;
  4. Étoffer, le profil IA et les réglages de l'IA.
- **Ce que l'étape 2 emprunte à l'étape 1 est construit côté serveur dans son lot 2** : les relations (lot 2 de l'étape 1), la fonction de recherche plein texte (lot 4) et les versions qui rendent les changements annulables (lot 6). Leurs écrans, puis les lots 3, 5, 7 et 8 de l'étape 1 (vues, fichiers, export et sauvegarde hebdomadaire, PWA), viennent ensuite.

## 2026-12-13 — Étape 2, lot 1 : capture, séances, Journal et « À ranger »

### Données

- **Une capture garde le texte tel qu'il a été tapé** (`captures.raw_text`). Elle est créée dès qu'on clique sur « Ranger », avant tout choix : rien n'est perdu si l'on s'arrête là (spec 6.1). Son texte reste modifiable tant qu'elle n'est pas rangée, puis il est figé (trigger, indice `capture_filed`).
- **Une capture ne se supprime pas : on la jette** (`status = 'discarded'`). Elle quitte « À ranger » mais reste en base. Les droits de suppression sont retirés au rôle `authenticated` : Supabase les accorde par défaut sur chaque nouvelle table.
- **Ranger à la main crée une séance.** La fonction `file_capture_as_session` crée, en une transaction, une fiche du type système `session` dans l'espace choisi, avec le texte en contenu (un paragraphe par ligne), puis marque la capture comme rangée. La maquette propose aussi « Ranger comme : nouvelle fiche, ajout à une fiche » : ces opérations arrivent avec le Bibliothécaire (lot 2), qui saura les proposer.
- **Annuler un rangement supprime la séance créée** (`unfile_capture`) et remet la capture dans « À ranger ». Sans historique des versions (prévu au lot 2), c'est la seule façon de revenir à l'état d'avant, et le texte reste dans la capture.
- **La date d'une séance est un jour (`AAAA-MM-JJ`), le jour local de l'utilisateur**, comme tout champ de genre « date » et comme le type Séance créé à l'étape 0. La spec (10.2) parle d'un `timestamptz`. Mais une séance se raconte au jour près, souvent après coup, et le Journal se lit par jour. L'heure du rangement reste dans `created_at`.
- **Les séances n'apparaissent pas dans la liste des fiches d'un espace** : elles ont leur propre écran, le Journal. L'élément « Séances » du menu « Plus » de l'espace ouvre le Journal filtré sur cet espace.

### Interface

- **Tant que l'IA ne range pas, le bouton principal s'appelle « Ranger »** et mène à « Où ranger ta séance ? ». Au lot 2, il devient « Ranger avec l'IA », avec « Ranger moi-même » à côté (spec 6.1). Ctrl+Entrée (Cmd+Entrée sur Mac) envoie le texte.
- **La touche N ouvre la capture depuis n'importe quel écran** (P7, spec 6.1). Sur « Aujourd'hui », elle place le curseur dans la zone. Ailleurs, elle ouvre la même zone dans une fenêtre. Elle ne fait rien pendant la saisie dans un champ, ni quand une fenêtre ou un menu est ouvert. Une touche seule, comme dans Gmail ou GitHub : Ctrl+N est réservé par le navigateur à l'ouverture d'une fenêtre.
- **Un texte pas encore envoyé reste dans ce navigateur**, pour le compte connecté (`localStorage`). Quitter l'écran ou recharger la page ne le perd pas. Une fois envoyé, il vit dans sa capture : une capture non rangée attend dans « À ranger », et « Aujourd'hui » affiche un lien discret vers cet écran tant qu'il en reste (spec 7).
- **Sans espace, l'étape « Où ranger » propose d'en créer un sur place.** La fenêtre « Nouvel espace » s'ouvre par-dessus et l'on revient au rangement avec le nouvel espace choisi, au lieu d'être envoyé dans la barre latérale (absente sur téléphone).
- **L'espace proposé est le dernier utilisé** (mémorisé dans ce navigateur), sinon le premier de la liste.
- **Les pièces jointes de la capture (photos, fichiers) attendent le lot 5 de l'étape 1** (fichiers et liens) : la colonne `attachments` existe déjà.
- **Le premier du mois s'écrit « 1er »** (« Mardi 1er décembre ») : le format de date du navigateur écrit « 1 ».

## 2026-12-13 — Étape 2, lot 2 : le Bibliothécaire

### Rangement par l'IA

- **L'app enregistre d'abord la capture, puis demande au Worker `api` de la ranger** (`POST /librarian/file`). Le Worker lit ce dont il a besoin avec le jeton de l'utilisateur (les règles RLS s'appliquent), interroge Gemini, vérifie la réponse, puis appelle `file_capture_with_ai` au nom de l'utilisateur. La clé Gemini ne quitte pas le Worker, et le Worker n'a aucun droit de plus que l'utilisateur.
- **La séance est créée tout de suite, le reste attend une validation.** La spec (8.4) range la séance d'office. Chaque autre opération (créer une fiche, modifier une fiche, relier la séance à une fiche) devient une proposition (`ai_proposals`), et aucune fiche ne change avant la validation. Appliquer certaines propositions sans validation, selon des réglages (spec 8.4), arrive au lot 4 avec les réglages de l'IA.
- **L'IA ne voit ni n'écrit aucun identifiant.** Le Worker lui donne des références courtes : `s1` pour un espace, `t1` pour un type, `e1` pour une fiche, `n1` pour une fiche qu'elle propose de créer. Il les retraduit ensuite, et ignore une référence inconnue : l'IA ne peut viser que ce qu'on lui a montré.
- **L'IA écrit les valeurs des champs en texte, et le Worker les convertit** selon la définition du champ : une option par sa valeur exacte, un nombre sans unité, une date en AAAA-MM-JJ, « oui » ou « non » pour une case. Une valeur qui ne convient pas est écartée, comme une valeur identique à celle de la fiche.
- **Le statut suit ce que dit le texte, même sans le nommer.** « J'ai enfin Wonderwall en entier » passe le morceau à « Appris ». Une fiche créée sans indication prend le premier statut, celui du début : « À apprendre » pour un morceau conseillé (spec, annexe A1). Les statuts sont donnés à l'IA dans l'ordre d'avancement.
- **Ce que l'IA lit** : les espaces actifs, les types de l'utilisateur avec leurs espaces, et au plus 20 fiches. Ce sont celles que la recherche plein texte trouve à partir des mots du récit (`search_entries`), puis les 8 dernières modifiées. Avant d'enregistrer une création, le Worker cherche une fiche du même type et du même titre : s'il en trouve une, la création devient une modification, sans doublon.
- **Le Worker borne la réponse** : au plus 10 fiches créées ou modifiées et 15 liens. Une date dans le futur devient aujourd'hui. Une durée hors de 1 min à 24 h est ignorée. Une citation absente du texte est retirée. La réponse est demandée en JSON, selon un schéma (sortie structurée de Gemini).
- **Le Worker réessaie deux fois, 1 s puis 3 s plus tard, quand Gemini répond 500, 503 ou 504** : une surcharge passe vite (Gemini a répondu 503, « high demand », pendant une évaluation en CI). Un 429 (quota) n'est pas réessayé.
- **L'app envoie l'heure locale avec son décalage horaire**, pour que « hier » ou « samedi » se comprennent depuis le jour de l'utilisateur. Elle envoie aussi le dernier espace utilisé, que l'IA prend quand le texte ne dit rien.
- **Le texte d'origine reste sur la séance** (`entries.raw_text`). Le contenu de la séance est le résumé réécrit par l'IA, et la page de la séance affiche « Texte d'origine » en dessous. Le texte d'une capture est figé dès que l'IA l'a rangée.

### Validation et annulation

- **Valider applique les propositions cochées en une transaction** (`decide_proposals`) : les créations d'abord, puis les modifications, puis les liens, qui peuvent viser une fiche tout juste créée. Un lien vers une création décochée est refusé avec elle.
- **Une fiche modifiée par l'IA garde son état d'avant dans son historique** (`entry_versions`). Annuler remet cet état et garde aussi celui qu'on annule. Annuler une création supprime la fiche, annuler un lien le retire.
- **Les fonctions qui appliquent et annulent une proposition sont dans un schéma `private`**, que l'API REST n'expose pas. L'app passe seulement par `decide_proposals`, `undo_decisions` et `unfile_capture`, qui tournent avec les droits de l'utilisateur.
- **« Annuler », après validation, remet les propositions en attente** sur l'écran de relecture (`undo_decisions`). « Modifier mon texte » annule tout le rangement : la séance et les propositions disparaissent, et l'on revient au texte (`unfile_capture`).
- **Vider un champ dans une modification veut dire « ne pas toucher à ce champ »**, pas « l'effacer » : l'app renvoie alors la valeur d'avant.

### Interface

- **« Ranger avec l'IA » est le bouton principal, « Ranger moi-même » est à côté** (spec 6.1). Ctrl+Entrée range avec l'IA.
- **L'écran de relecture n'a qu'un bouton principal, et son nom dit ce qui va se passer** : « Tout valider », « Valider (2) » ou « Garder seulement la séance ». Tout est coché par défaut (spec 6.1). Les liens tiennent sur une seule ligne (« Relier la séance à Wonderwall et Hotel California »). « Détails » montre la phrase du récit, la raison et les champs, qu'on peut changer.
- **Si l'IA échoue, le récit reste dans « À ranger ».** Quota du jour atteint ou aucun espace : « Ranger moi-même » passe en premier. Autre erreur : « Réessayer ». « Plus tard » laisse le récit en attente.
- **Dans « À ranger », un récit dont les propositions attendent offre « Vérifier », pas « Jeter »** : sa séance existe déjà. Pour s'en défaire : « Vérifier », « Modifier mon texte », puis « Jeter ».
- **Le message de quota ne propose pas encore de passer par Claude** : la connexion MCP (spec 8.2) arrive à l'étape 4.

### Suivi et tests

- **Chaque appel à l'IA laisse une ligne dans `ai_usage`** (fonction, modèle, jetons, réussite), écrite par le Worker au nom de l'utilisateur. Elle servira à montrer la consommation (spec 8.1). Un appel qui échoue est noté aussi.
- **Un test d'évaluation raconte le récit A1 de la spec au vrai Gemini à chaque push sur `main`** (job `librarian-eval`, `npm run eval:librarian`). Il ne bloque pas le déploiement : les réponses d'un modèle varient, et le quota gratuit peut être épuisé ou Gemini surchargé (le test est alors sauté, avec un avertissement). Il signale qu'un changement du prompt ou du modèle fait moins bien comprendre ce récit.
- **Les tests d'intégration du Worker tournent contre la base locale**, avec une IA simulée, dans le job Database : lecture du contexte avec les droits de l'utilisateur, rangement, validation, refus d'une capture déjà rangée ou modifiée, isolement des comptes.
- **Les écrans sont testés avec un Bibliothécaire simulé**, qui range par le dépôt en mémoire comme le Worker range par `file_capture_with_ai`. La suite « contrat » vérifie que le dépôt en mémoire et Supabase traitent les propositions de la même façon.

### Reporté

- **Réécrire le contenu d'une fiche** (`rewrite_entry`) : au lot 4, avec Étoffer.
- **Compétences, preuves et niveaux** : à l'étape 3.

## 2026-12-13 — Étape 2, lot 3 : création guidée d'un espace

### Déroulé

- **« Nouvel espace » demande un nom et, au choix, une phrase de contexte** (spec 6.2). « Continuer avec l'IA » est le bouton principal. « Commencer vide » crée l'espace seul, comme avant, et reste possible à chaque étape.
- **L'IA pose de 3 à 6 questions, une à la fois, les plus utiles d'abord**, chacune avec 2 à 4 exemples. Un exemple cliqué s'ajoute à la réponse. « Je ne sais pas » passe la question. « Arrêter les questions » demande la proposition tout de suite, avec les réponses déjà données. Entrée passe à la suite, Maj+Entrée va à la ligne.
- **Deux appels à l'IA par espace** : un pour les questions, un pour la proposition (`POST /space-setup/questions`, `POST /space-setup/proposal`). Les questions ne s'adaptent donc pas aux réponses précédentes : un appel par question userait trop vite le quota gratuit.
- **Les questions portent sur ce que ce lot sait proposer** : ce qu'on suit, ce qu'on garde, les statuts et les notes, les liens. Pas de rappels, d'objectifs ou de planning, et rien sur les séances, que le journal suit déjà.
- **Rien n'est enregistré avant la validation.** Les questions et la proposition ne sont pas gardées : fermer le dialogue les perd. Un clic à côté ne le ferme donc pas. La croix et Échap le ferment.

### Proposition

- **L'IA propose de 1 à 5 types (le plus souvent 1 à 3), chacun avec 2 à 8 champs et une raison.** Elle peut aussi proposer de reprendre dans le nouvel espace un type qui existe déjà, désigné par une référence courte (`t1`), comme pour le Bibliothécaire.
- **Le Worker vérifie la réponse avant de la montrer.** Seuls les genres de champ modifiables passent. Un champ à choix sans choix est écarté. L'unité et les bornes ne restent que sur un nombre, et des bornes inversées sont retirées. Les champs « Titre », « Nom », « Notes », « Contenu » ou « Description » sont écartés : chaque fiche a déjà un titre et un contenu. Au plus 12 champs par type. Un type proposé avec le nom d'un type existant devient une reprise de ce type.
- **L'icône vient d'une liste fermée de 28 icônes**, la même pour l'app et le Worker (`TYPE_ICON_NAMES`). Une icône inconnue est retirée, et l'icône par défaut s'affiche.

### Vérification et création

- **L'écran « Vérifie avant de créer » reprend celui du Bibliothécaire** : une ligne par type à créer et par type à reprendre, tout coché, et « Détails » pour renommer le type, décocher ou renommer un champ, changer ses choix (avec l'éditeur de choix de l'éditeur de types). Un seul bouton principal : « Tout valider », « Valider (2) », ou « Commencer vide » quand tout est décoché.
- **Le genre d'un champ ne se change pas ici**, comme dans l'éditeur de types : on décoche le champ, puis on l'ajoute plus tard avec le bon genre.
- **La validation attend qu'un type ou un champ gardé ait un nom, et que ses choix soient distincts** : les règles de l'éditeur de types. Le problème s'affiche en orange sous le champ et au-dessus du bouton.
- **Les clés des champs et les valeurs des choix sont refaites à partir des noms finaux** : rien ne les utilise encore.
- **La création est une seule transaction** (`create_space_with_types`, avec les droits de l'utilisateur) : l'espace, ses nouveaux types, et la proposition dans l'espace des nouveaux types et des types repris (`type_spaces`). Un type d'un autre compte ou un type système est ignoré. Les nouveaux types gardent l'ordre de la proposition dans les listes.
- **Si l'IA échoue** : quota du jour atteint, « Commencer vide » passe en premier ; autre erreur, « Réessayer » puis « Commencer vide ». Une proposition vide le dit et propose de commencer vide.

### Suivi et tests

- **Chaque appel laisse une ligne dans `ai_usage`** (`space_questions`, `space_proposal`), y compris un appel qui échoue ou une réponse illisible.
- **Une deuxième évaluation sur le vrai Gemini tourne à chaque push sur `main`** (`npm run eval:setup`) : un espace « Jeux vidéo » dont les réponses décrivent le type Jeu de la spec (annexe A4). Attendu : 3 à 6 questions, puis un type « Jeu » avec un statut d'au moins 3 étapes (dont « fini » et « abandonné »), une note sur 20, une date et une case à cocher, sans reprendre « Morceau » ni « Leçon ». Le job `librarian-eval` devient `ai-eval` (« AI evaluations »), avec une étape par évaluation : la seconde tourne même si la première échoue. Trois appels par push, sur le quota gratuit ; il ne bloque toujours pas le déploiement.
- **Les écrans sont testés avec un Worker simulé**, la suite « contrat » vérifie `createSpaceWithTypes` sur le dépôt en mémoire et sur Supabase, et des tests pgTAP vérifient la fonction : tout ou rien, ordre des types, types d'un autre compte ignorés.

### Reporté

- **Vues, compétences, formats d'entraînement et widgets** (spec 6.2, point 3) : l'IA les proposera quand ils existeront (étape 1 pour les vues, 3 pour les compétences, 5 pour les entraînements et les widgets).
- **Le Bibliothécaire qui propose d'ajouter un champ manquant** (spec 6.2, point 5) : au lot 4.

## 2026-12-14 — Étape 2, lot 4 : réglages de l'IA, Étoffer et réécriture

### Réglages de l'IA

- **Profil IA : des notes libres, 1 000 caractères au plus** (spec 8.7), dans la table `ai_profile`. Le Worker les place en tête de chaque prompt (Bibliothécaire, création d'espace, Étoffer, réécriture), présentées comme ce que la personne dit d'elle-même, pas comme des consignes. Le profil « généré » par l'IA viendra plus tard ; sa colonne existe déjà, vide.
- **Politique de validation** (spec 8.4), dans `user_settings.validation` : créer une fiche, remplir ou changer des champs, relier des fiches, chacun « À valider » ou « Automatique » ; la réécriture se règle type par type. Ce qui manque ou est inconnu vaut « À valider ». Deux règles fixes, qui ne sont pas des réglages : la séance d'un récit est toujours créée tout de suite, et un champ ajouté à un type attend toujours la validation.
- **Ce qui est automatique est appliqué dès l'enregistrement des propositions**, dans la même transaction (`private.apply_automatic`). Un lien attend tant qu'un de ses bouts n'existe pas encore (une fiche à créer encore à valider) ; une modification qui ne s'applique plus (fiche changée) attend aussi. Les propositions appliquées ainsi restent dans la liste, marquées « Déjà fait selon tes réglages », et « Annuler » les défait avec le reste : tout redevient à vérifier. Un récit dont tout a été appliqué passe directement à « C'est rangé ! ».
- **« Proposer Étoffer » se règle type par type** (`user_settings.ai.enrich_off`) : il décide seulement si le bouton apparaît après une modification ; Étoffer reste dans le menu.
- **Consommation IA du jour** : le nombre d'appels par fonction depuis minuit, heure du Pacifique (le moment où repart le quota gratuit de Gemini, vers 9 h à Paris), avec les échecs. Les deux appels de la création d'espace font une seule ligne. Le bouton « Tester l'IA » rejoint cette carte.

### Le Bibliothécaire propose un champ manquant

- **Au plus un champ par récit, toujours à valider** (`add_field`). Il faut une citation exacte du récit, un genre parmi ceux que l'éditeur de types sait gérer, et un nom absent du type. Un choix (select, statut) doit avoir au moins deux options. La clé vient du nom, comme dans l'éditeur de types.
- **Un champ refusé n'est plus proposé** pour ce type : le Worker lit les `add_field` refusés avant de vérifier la réponse.
- **Si le champ a été ajouté entre-temps, la proposition est marquée refusée** au lieu d'échouer. L'annuler retire le champ du type ; les valeurs déjà saisies restent dans les fiches, cachées, et reviennent avec le champ.

### Étoffer

- **Étoffer remplit les champs vides et propose des liens, à partir de la base seulement** (spec 6.5) : le titre et les notes de la fiche, les séances qui la mentionnent (les 8 plus récentes, leur début de texte), et jusqu'à 15 autres fiches trouvées par la recherche ou récentes. Pas de recherche sur le Web.
- **Une proposition par champ, avec une citation retrouvée dans la fiche ou les séances** ; une valeur sans citation est écartée. Les liens sont « en rapport avec » (`related_to`), 5 au plus, vers des fiches que la fiche ne touche pas encore.
- **Un champ n'est rempli que s'il est toujours vide au moment d'appliquer** (`only_empty`) : une valeur saisie entre-temps est gardée. Annuler ne vide que les champs dont la valeur n'a pas changé depuis.
- **Rien à demander, pas d'appel** : sans champ vide ni fiche à relier, le Worker répond sans appeler l'IA.
- **Le bouton « ✨ Étoffer » apparaît 20 secondes après une modification enregistrée**, à côté de « Enregistré », pour les fiches des types de l'utilisateur. Une demande encore en attente revient à l'ouverture de la fiche ; en redemander une remplace celles qui attendent.

### Réécriture

- **« Réécrire proprement » ne touche que le contenu**, jamais le titre ni les champs. Le texte d'avant va dans `raw_text` (« Texte d'origine ») : le premier seulement, si la fiche est réécrite plusieurs fois. Chaque état reste dans l'historique des versions.
- **Seuls les textes simples se réécrivent** : titres, paragraphes, listes, citations, entre 20 et 6 000 caractères. Un texte avec du code, un tableau, des cases à cocher ou un encadré ne la propose pas : l'IA les abîmerait. L'IA renvoie des blocs (titre, sous-titre, paragraphe, puce, numéro, citation), que le Worker transforme en document.
- **Une réécriture qui perd plus de 60 % du texte est refusée** comme réponse de travers. Un texte déjà propre le dit, sans rien proposer.
- **Si le texte a changé depuis que l'IA l'a lu, la réécriture n'est pas appliquée** (`entry_changed`) : elle perdrait les nouveaux mots. L'écran propose de la relancer.

### Liens d'une fiche

- **Une section repliée « Liens (n) » en bas de la fiche** liste les liens dans les deux sens : une séance par sa date et son début de texte, une autre fiche par son titre et son type. Un lien se retire d'un clic ; les fiches restent. Les fiches à la corbeille n'y figurent pas.

### Tests

- **Une troisième évaluation sur le vrai Gemini** (`npm run eval:entry`) : Étoffer sur Wonderwall doit trouver exactement le capo 2 (dans les notes) et 87 bpm (dans une séance), et la réécriture doit garder les mots importants. Cinq appels par push.
- **La suite « contrat » couvre les réglages, la politique au rangement, Étoffer, la réécriture et les liens** sur le dépôt en mémoire et sur Supabase ; pgTAP vérifie les fonctions, l'isolation entre comptes comprise.


## 2026-12-14 — Étape 1, lot 2 : relations, liens entrants et mentions @

### Relier à la main

- **« Relier à une fiche »**, dans le menu « Plus » de la fiche et au bas de la section « Liens ». On choisit le lien, puis la fiche. Cinq choix, lus depuis la fiche ouverte : « est en rapport avec », « fait partie de », « contient », « est un prérequis de », « demande d’abord ». « Contient » et « demande d’abord » enregistrent les deux premiers genres dans l’autre sens : la base ne garde que les trois genres de la spec (5).
- **La fiche se trouve par son titre** (`find_entries`) : ceux qui commencent par les mots tapés d’abord, puis les plus récents, sans tenir compte des accents ni de la casse. Sans rien taper, les dernières fiches modifiées. Les séances et les autres types système ne sont pas proposés. La recherche plein texte (lot 4) cherchera aussi dans le contenu.
- **Cliquer une fiche crée le lien tout de suite** ; Entrée prend la première. Relier deux fois rend le même lien, et « en rapport avec » vaut dans les deux sens.
- **Un lien qui tournerait en rond est refusé** (`link_entries`, indice `link_loop`) : A fait partie de B, qui fait partie de A, même par plusieurs étapes ; de même pour les prérequis. L’arbre de compétences de l’étape 3 lira ces liens comme une hiérarchie. Le message s’affiche en orange dans la fenêtre.

### Liens entrants

- **La section « Liens (n) » range les liens par genre**, dans les deux sens : fait partie de, contient, prérequis de, demande d’abord, en rapport avec, mentionne, mentionnée dans, puis les séances (les plus récentes d’abord). Elle reste repliée, et s’ouvre sur le lien qu’on vient d’ajouter.

### Mentions @

- **Taper @ dans le contenu ouvre la liste des fiches** dont le titre contient ce qui suit, avec la même recherche. Flèches, Entrée ou Tab pour choisir, Échap pour fermer. La mention garde l’identifiant de la fiche et son titre du moment (`mention`, `attrs.id` et `attrs.label`).
- **Une mention affiche le titre actuel de la fiche et l’ouvre d’un clic.** Le titre enregistré ne sert que si la fiche n’a pas encore été relue. Une fiche à la corbeille s’affiche barrée, sans lien. Le texte de recherche (`content_text`) garde le titre du moment de la mention.
- **La base relie la fiche à chaque fiche mentionnée** (genre « mentionne »), quel que soit l’auteur du texte : l’app, l’IA, une version restaurée (trigger `sync_content_mentions`). Seul ce qui change est touché : une mention retirée du texte retire son lien, une nouvelle en ajoute un. Les liens faits autrement restent, comme ceux d’une séance vers ses morceaux, posés par le Bibliothécaire.
- **Un lien venu d’une mention ne se retire pas depuis la section « Liens »** : il part avec la mention. La ligne l’indique (« mentionnée dans ton texte »).
- **Un texte avec une mention n’est pas proposé à la réécriture** : l’IA la perdrait (comme le code ou les tableaux, lot 4 de l’étape 2).

### Reporté

- **Le champ « Lien vers une fiche » (`entry_ref`, spec 10.3)** : il demande de choisir le type visé dans l’éditeur de types et de garder le champ et sa relation d’accord. Il viendra avec les vues (lot 3), qui en ont besoin pour filtrer et regrouper.
- **Créer une fiche depuis le menu @ ou la fenêtre « Relier »** : pour l’instant, on crée d’abord la fiche.
- **La note d’un lien** (`relations.note`) : rien ne l’affiche encore.

## 2026-12-14 — Une limite de temps pour l’IA

- **Gemini garde parfois un appel ouvert sans jamais répondre**, au lieu de renvoyer une erreur 503 (des cas sont signalés en décembre 2026). L’app tournait alors sans fin, et les évaluations de la CI dépassaient leurs 120 s.
- **Le Worker abandonne un appel au bout de 90 s**, lecture de la réponse comprise. Un appel prend d’habitude de 5 à 30 s, jusqu’à 50 s quand Gemini est chargé (constaté en CI le même jour). L’abandon compte comme une erreur passagère (504), sans nouvel essai : la personne a assez attendu. L’écran affiche « L’IA n’a pas répondu » et propose de réessayer, et le récit reste dans « À ranger ».
- **L’app cesse d’attendre le Worker au bout de 3 minutes**, au cas où le Worker lui-même ne répondrait pas.
- **Les évaluations sur le vrai Gemini ne tournent plus à chaque push**, seulement quand il change le Worker `api`, les évaluations ou le code partagé que l’IA lit (types de champs, schémas des réponses). Elles utilisent la même clé, donc le même quota gratuit, que l’app. Le 2026-12-14, trois pushes l’ont épuisé, et « Ranger avec l’IA » a répondu « quota atteint » alors que la carte de consommation n’affichait que 5 appels (elle ne compte que ceux de l’app). Un lancement à la main (« Run workflow ») les fait toujours tourner.

## 2026-12-14 — Étape 1, lot 4 : recherche plein texte et palette Ctrl+K

### La recherche (`search_all`)

- **Tous les mots tapés doivent se trouver**, dans le titre, les champs texte ou le contenu (la colonne `search` de 10.5, poids A, B, C). Chaque mot compte comme le début d’un mot (« wonderw » trouve « Wonderwall » pendant la frappe) ou comme le mot entier sous une autre forme (« événement » trouve « événements »). Le début d’un mot ne cherche pas sa racine : « cali » trouve « California », pas « calme ». Accents et majuscules ne comptent pas ; les mots vides (« le », « de ») sont ignorés.
- **Un titre qui contient ce qui est tapé passe devant**, puis l’ordre de `ts_rank`, puis les plus récents.
- **Les séances sont trouvées aussi** : elles gardent ce qui a été fait. Elles s’affichent « Séance du 13 décembre 2026 ». Les fiches à la corbeille ne le sont pas.
- **Chaque résultat donne un extrait** autour des mots trouvés (`ts_headline`, une vingtaine de mots), les mots marqués par deux caractères de la zone privée d’Unicode (U+E000 et U+E001) que l’app surligne : aucun HTML ne passe de la base à l’écran. Sans mot trouvé dans le contenu, le début du texte.
- **Les fichiers et les transcriptions** rejoindront les résultats quand ils existeront (lot 5). `search_entries`, celle du Bibliothécaire, reste telle quelle : elle ne cherche que des mots entiers.

### La palette Ctrl+K

- **Ctrl+K (Cmd+K sur Mac) l’ouvre depuis n’importe quel écran**, même pendant la frappe dans l’éditeur, et la referme. Elle ne s’ouvre pas par-dessus une autre fenêtre.
- **Sans rien taper, les fiches modifiées en dernier** ; puis les 8 meilleurs résultats, avec leur extrait, et « Voir tous les résultats » en dernier. Flèches, Entrée, Échap. Si Entrée arrive avant les résultats de ce qui vient d’être tapé, elle mène à l’écran « Chercher ».
- **Faite à la main plutôt qu’avec cmdk** (cité en 11) : une liste et un champ suffisent, sur la fenêtre déjà utilisée ailleurs, sans dépendance de plus. cmdk ferait aussi son propre tri, alors que l’ordre vient de la base.

### L’écran « Chercher »

- **La recherche reste dans l’adresse** (`/chercher?q=…&espace=…&type=…`) : en revenant d’une fiche, les résultats sont là. Filtres par espace et par type (les séances comprises). 50 résultats au plus.
- **Sur téléphone**, pas de Ctrl+K : « Chercher » est dans le menu.

## 2026-12-14 — Étape 1, lot 6 : historique des versions et corbeille

### Quand une version est gardée

- **Pas à chaque enregistrement** : l’app enregistre une fiche à peu près chaque seconde pendant la frappe, l’historique en serait noyé. La spec (12) dit « chaque modification » : on garde plutôt l’état d’avant chaque séance de modification.
- **Une version garde l’état qu’avait la fiche avant un changement** (déclencheur `keep_entry_version`, acteur `user`, raison `edit`) :
  - fait après une pause d’au moins 10 minutes ;
  - fait juste après un changement de l’IA, une restauration ou une annulation : ce qu’ils ont écrit est gardé aussi.
- **L’IA, une restauration et une annulation gardent leur propre version** (avec leur acteur et leur raison) dans la même transaction que leur changement : le déclencheur n’en ajoute pas.
- **Une modification par le Worker (rôle de service) reste au compte de la personne** : la version prend le propriétaire de la fiche, pas `auth.uid()`.
- Mettre à la corbeille ou en sortir ne garde pas de version.

### L’historique d’une fiche

- **« Historique des versions » dans le menu « Plus »** : les états gardés, du plus récent au plus ancien (100 au plus), avec leur date et ce qui a suivi (« Avant tes modifications », « Avant « Étoffer » »…).
- **Une version s’ouvre sur ce qu’elle contenait** : titre, champs, texte. « Restaurer cette version » la remet en un clic (`restore_entry_version`). L’état d’avant reste dans l’historique : une restauration s’annule en restaurant celui-là. Pas de confirmation, donc.
- **Le texte s’affiche en clair, sans mise en forme**, et sans comparaison avec l’état actuel : à revoir si l’usage le demande.

### La corbeille

- **Un lien « Corbeille » dans la barre latérale**, sous « Chercher ». Elle liste fiches et séances, les dernières mises d’abord, avec le nombre de jours restants. « Restaurer » les remet telles quelles ; la poubelle les supprime définitivement après confirmation, avec leur historique et leurs liens.
- **Une fiche à la corbeille reste lisible par son adresse** et se restaure de là (« Restaurer la fiche »).
- **Purge après 30 jours chaque nuit** (pg_cron, 3 h 17 UTC, `private.purge_trash`), pour tous les comptes. Une séance supprimée laisse son récit d’origine (la capture garde son texte, sans lien vers la séance).


## 2026-12-14 — Étape 1, lot 3 : vues tableau et galerie, champ « Lien vers une fiche »

### Les vues d’un espace

- **Sur la page de l’espace, sous « Nouvelle fiche »**, en onglets : « Toutes les fiches » d’abord, toujours là, puis les vues créées pour cet espace. La spec (7) range les vues dans le menu « Plus » ; tant que le chemin de compétences (étape 3) n’occupe pas la page, les fiches y restent visibles directement.
- **Une vue = une disposition (tableau ou galerie) et un type, ou tous les types**. Avec un seul type, ses champs deviennent des colonnes, des filtres et des groupes ; avec tous, on a le titre, le type et les dates. Le type et la disposition ne changent plus après la création (comme le genre d’un champ).
- **Réglages d’une vue dans une seule fenêtre « Modifier la vue »** (nom, tri, filtres, regroupement, champs affichés, couverture), enregistrés ensemble, plutôt qu’une barre de boutons à la Notion. Une ligne sous les onglets résume ce que fait la vue (« 3 fiches · Triée par note, décroissant · 1 filtre · regroupée par statut »).
- **Un clic sur un en-tête de colonne trie** : croissant, décroissant, puis retour à l’ordre par défaut (modifiées en dernier d’abord). Sur une vue enregistrée, ce tri est gardé ; sur « Toutes les fiches », il dure le temps de la visite.
- **Tri sur une seule clé**, les valeurs vides toujours à la fin. Un statut ou un choix se trie dans l’ordre de ses choix.
- **Filtres : toutes les conditions doivent être remplies** (8 au plus). Conditions selon le genre : contient (texte), est (choix, statut, type), contient l’un de (choix multiples), est cochée ou non, au moins / au plus (nombres, notes, durées), à partir du / jusqu’au (dates), est vide / est rempli. Un filtre pas encore rempli, ou sur un champ supprimé, ne filtre rien.
- **Regroupement par choix unique, statut, case à cocher, lien vers une fiche ou type** : groupes dans l’ordre des choix, « Non renseigné » à la fin, seuls les groupes non vides s’affichent. Pas par choix multiples (une fiche serait dans plusieurs groupes).
- **Galerie** : la couverture vient d’un champ « Lien » vers une image ou d’un champ « Vidéo YouTube » (miniature de YouTube) ; sans image, l’icône du type. Les images jointes servent de couverture depuis le lot 5.
- **Tout est calculé dans l’app** à partir des fiches de l’espace (avec leurs champs) : un espace en compte quelques centaines au plus. La table `views` (depuis l’étape 0) garde les réglages dans `config` ; la base refuse désormais un `config` qui n’est pas un objet.
- Les vues proposées par l’IA à la création d’un espace (spec 6.2) viendront plus tard : la création guidée ne propose encore que des types.

### Le champ « Lien vers une fiche » (`entry_ref`)

- **Ajouté à l’éditeur de types**, avec le type des fiches proposées (ou n’importe quel type) dans `ref_type_id`. L’IA ne le propose ni ne le remplit : choisir une fiche reste à la personne. Il n’entre donc pas dans `EDITABLE_FIELD_KINDS` (les genres de l’IA), mais dans `TYPE_EDITOR_FIELD_KINDS`.
- **Sur une fiche** : la fiche choisie (lien), « Changer » et une croix pour la retirer. Le choix se fait dans une recherche par titre limitée au type demandé (`find_entries` prend un `p_type_id`).
- **Le lien est un lien « mentions »**, créé par la base (déclencheur `sync_mentions`, qui remplace `sync_content_mentions`) : les mentions @ du texte et les champs de lien sont suivis ensemble, si bien qu’un lien reste tant que le texte ou un champ pointe encore vers la fiche. Il s’affiche dans « Liens » avec « par le champ « … » » et ne se retire qu’en vidant le champ.
- Si le type change (champ supprimé ou changé de genre), les liens déjà faits restent : ils ne viennent plus d’un champ et se retirent à la main dans « Liens ».

## 2026-12-14 — Étape 1, lot 5 : fichiers des fiches, liens YouTube et GitHub

### Fichiers

- **Une fiche reçoit des PDF, des textes (.txt, .md) et des images, jusqu’à 50 Mo chacun** (la limite par fichier du plan gratuit de Supabase). Les PPTX, l’audio et les vidéos viendront avec l’étape 4. Le genre se lit à l’extension : les navigateurs ne donnent pas de type fiable pour le Markdown.
- **Trois façons d’ajouter** : « Ajouter un fichier » dans le menu « Plus » de la fiche, le même bouton dans la section « Fichiers », ou un glisser-déposer n’importe où sur la page (un cadre l’annonce pendant le glissement). La section « Fichiers » n’apparaît qu’une fois un fichier ajouté : une fiche sans fichier reste sobre.
- **Stockage** : bucket privé `files` de Supabase Storage, chemin `<compte>/<id du fichier>` (le nom reste dans la table `files`). Chaque compte ne lit, n’ajoute et ne supprime que dans son dossier. Les fichiers s’ouvrent par des liens signés valables une heure, redemandés avant qu’ils n’expirent.
- **La ligne de `files` est créée avant l’envoi** (état « en cours d’envoi »), puis le contenu est envoyé : aucun contenu stocké sans sa ligne. Une ligne restée « en cours d’envoi » (onglet fermé) se signale et se supprime.
- **Le texte est lu dans le navigateur**, page par page pour un PDF (pdf.js, chargé seulement à la première lecture : la page d’accueil ne grossit pas), en morceaux d’environ 20 000 caractères coupés aux retours à la ligne pour un texte. Il est enregistré dans `file_pages` par `save_file_pages`, par parties de 200 pages. Si la lecture est interrompue ou échoue, « Relancer la lecture » relit le fichier stocké. Un PDF scanné (sans texte) l’indique : la reconnaissance de texte n’est pas prévue ici.
- **Supprimer un fichier est définitif** (pas de corbeille pour les fichiers), après confirmation. Le contenu stocké ne peut pas être supprimé depuis SQL (Supabase l’interdit) : quand une ligne de `files` disparaît, seule ou avec sa fiche (purge nocturne de la corbeille, suppression définitive), un déclencheur note le chemin dans `storage_cleanup`, et l’app supprime ces contenus par l’API Storage, juste après la suppression et à chaque ouverture.
- **Une fiche à la corbeille garde ses fichiers** : ils reviennent avec elle.
- **Recherche** : `search_all` renvoie aussi les pages des fichiers (trois au plus par fichier), avec le nom du fichier et la page. Le résultat « Cours 3.pdf, page 12 » ouvre la fiche sur ce fichier, mis en évidence, avec « Ouvrir à la page 12 » (le lecteur PDF du navigateur comprend `#page=12`).
- **Galerie** : la couverture peut être « Image jointe à la fiche » (la première image ajoutée). Une couverture tirée d’un champ prend aussi l’image jointe quand le champ est vide. Une nouvelle galerie sans champ d’image prend l’image jointe par défaut.
- **Pas de champ « Fichier » ni d’image dans le texte pour l’instant** : la section « Fichiers » suffit. Les pièces jointes des captures sont reportées (voir `plan.md`).

### Liens YouTube et GitHub

- **Sous un champ « Vidéo YouTube »** : miniature, titre et chaîne ; **sous un champ « Repo GitHub »** : nom, description, étoiles, langages principaux, sujets, date du dernier push, « archivé ».
- **Lus par le navigateur, pas par le Worker** : l’oEmbed de YouTube et l’API de GitHub acceptent les appels de n’importe quel site, sans clé. La spec (11) confiait YouTube et GitHub au Worker ; ce sera nécessaire pour l’import de playlists (clé de l’API YouTube Data, étape 6) et les repos privés, pas ici. Sans compte, GitHub permet 60 appels par heure et par adresse IP, ce qui suffit à un usage personnel.
- **Les détails sont gardés** (table `link_previews`, un par lien et par compte) et relus quand ils ont plus d’une semaine, ou sur « Relire les détails ». Une vidéo privée ou un repo introuvable (ou privé) le disent ; si GitHub limite les appels, ce qui était gardé reste affiché.
- **Le README et l’arborescence d’un repo** ne sont pas lus : ils serviront à l’IA à l’étape 4 (lecture des repos). Les tableaux et les cartes de galerie montrent toujours l’adresse du lien, pas son titre.


## 2026-12-14 — Étape 1, lot 7 : export ZIP et sauvegarde hebdomadaire

### « Tout exporter »

- **Dans Réglages, carte « Tes données »**. Le ZIP est construit dans le navigateur (fflate, chargé seulement au clic) : l’app lit chaque table du compte (la sécurité des lignes la limite à ses propres données), puis chaque fichier joint, un par un. Aucun serveur n’intervient, et la limite est la mémoire du navigateur, largement suffisante pour un usage personnel.
- **Contenu** (spec 13) : `data.json` (toutes les lignes, table par table, y compris l’historique, les captures et les propositions de l’IA, sans les vecteurs de recherche que la base recalcule), `fiches/<espace>/<titre>.md` et `LISEZMOI.md`. Les fiches sont rangées dans le dossier de leur **premier** espace (pas de copie par espace), les séances dans `journal/<date> <titre>.md`, les fiches de la corbeille dans `corbeille/`. Les fichiers joints d’une fiche sont dans un dossier du même nom qu’elle, à côté.
- **Markdown** : les champs sont dans l’en-tête YAML, sous leur nom affiché (« Statut: "Appris" », « Durée: "1 h 30" ») ; un champ « Lien vers une fiche » devient `[[Titre]]`, lien que suit Obsidian. Les mentions @ et la section « Liens » sont des liens relatifs vers les autres fichiers `.md`, lisibles partout (GitHub, VS Code, Obsidian). Les encadrés deviennent `> [!NOTE]` (Obsidian et GitHub les affichent). Le code du lot est partagé (`packages/shared/src/export.ts`) : l’app et la sauvegarde écrivent exactement le même arbre.
- **Noms de fichiers** acceptés par Windows, macOS et Linux (caractères interdits retirés, 80 caractères au plus) ; deux fiches de même titre deviennent « Titre » et « Titre (2) », dans l’ordre de création, pour que les noms ne changent pas d’une semaine à l’autre.
- **Un fichier joint introuvable dans le stockage n’arrête pas l’export** : il est nommé dans `LISEZMOI.md` et signalé à l’écran. Toute autre erreur (réseau) arrête l’export, avec « Réessayer » : une sauvegarde à trous en silence serait pire qu’un échec.
- **Pas d’import de `data.json` pour l’instant** : la restauration passe par la sauvegarde hebdomadaire (`docs/restauration.md`).

### Sauvegarde hebdomadaire

- **Un dépôt privé dédié, `damdipedia-sauvegarde`**, avec un seul workflow (source : `tools/backup/repo`). Il prend le code de sauvegarde dans le dépôt public de l’app à chaque lancement : changer la sauvegarde ne demande pas de toucher au dépôt privé. Le workflow tourne dans le dépôt privé, pas dans le dépôt public, dont les journaux d’Actions sont publics.
- **Chaque lundi à 04:23 UTC**, et à la demande (« Run workflow »). Trois parties, commitées ensemble : `base/` (dumps `supabase db dump` des rôles, du schéma et des données, liste des migrations appliquées, version du code), `stockage/` (copie exacte du bucket `files`, absent d’un dump de base) et `export/<adresse du compte>/` (le même contenu que « Tout exporter », pour chaque compte). Git garde chaque semaine ; un fichier inchangé ne prend pas de place en plus.
- **Exclus du dump des données** : les sessions et jetons de connexion (inutiles pour restaurer, et réutilisables par qui lirait le dépôt), les buckets, les objets du stockage et les tâches planifiées (recréés par les migrations ou copiés à part).
- **Restauration = migrations, puis données** : le schéma vient des migrations du dépôt, à la version notée dans la sauvegarde (`db push`), et non du `schema.sql`, qui n’a pas les règles d’accès au stockage. Les données entrent avec les déclencheurs coupés (`session_replication_role = replica`), puis les fichiers sont renvoyés par `npm run restore-files`. Procédure écrite et testée le 2026-12-14 entre deux piles Supabase locales : `docs/restauration.md`.
- **Deux secrets, dans le dépôt privé seulement** : `SUPABASE_DB_URL` (adresse du pooler de sessions avec le mot de passe de la base : les machines de GitHub n’ont pas d’IPv6, l’adresse directe ne marche pas, point « à vérifier » de la spec 13) et `SUPABASE_SECRET_KEY` (une clé secrète dédiée, révocable seule). Le jeton d’accès de la CI ne sert pas : il expire au bout d’un an, et la sauvegarde s’arrêterait sans bruit.
- **En cas d’échec**, GitHub envoie un e-mail (workflow planifié). Les machines de GitHub peuvent retarder un lancement planifié de quelques minutes à une heure.

## 2026-12-15 — Étape 1, lot 8 : PWA installable

- **vite-plugin-pwa** (spec 11), version 2.0, qui accepte Vite 8. Manifeste : nom, couleurs du thème sombre, icônes PNG 192 et 512, une icône « maskable » pour Android, une icône Apple, et trois raccourcis (Chercher, Journal, À ranger) dans le menu de l’icône installée. Les PNG sont tirés du logo (le « D » sur fond vert, en Nunito) et rangés dans `apps/web/public`.
- **Le service worker garde la coquille de l’app** (pages, scripts, styles, icônes, Nunito latin : environ 1,9 Mo) : l’app installée s’ouvre aussitôt. La lecture des PDF (2 Mo) et la police japonaise (129 fichiers) ne sont gardées qu’à leur premier usage. **Les données restent en ligne** : l’usage hors ligne viendra plus tard (spec 16). Sans réseau, l’app s’ouvre et le dit (« Pas de connexion… »), au lieu de charger sans fin.
- **Un raccourci réutilise la fenêtre ouverte** (manifeste `launch_handler: focus-existing`, Chrome et Edge) : la fenêtre passe au premier plan et va à la page du raccourci comme après un clic dans l’app, donc sans recharger une page en cours de saisie. Ailleurs, un raccourci ouvre une nouvelle fenêtre.
- **Une nouvelle version attend l’accord de la personne** : un bandeau « Une nouvelle version de DamdiPedia est prête » avec « Mettre à jour ». Une mise à jour automatique rechargerait la page en pleine saisie. L’app cherche une nouvelle version toutes les heures. Si une page ouverte avant un déploiement demande un script qui n’existe plus, elle se recharge une fois sur la nouvelle version.
- **Le bandeau ne vient que si une fenêtre ouverte tourne sur l’ancienne version.** Si toutes les fenêtres de DamdiPedia se ferment après le téléchargement d’une nouvelle version, le navigateur l’applique à la réouverture, sans bandeau. Pour savoir quelle version tourne, la carte « Application » affiche le commit du build et sa date (« Version 4d8ef5b du 15/12/2026 à 11:29 »).
- **Réglages, carte « Application »** : « Installer DamdiPedia » quand le navigateur le propose (Chrome, Edge), sinon la marche à suivre (icône de la barre d’adresse, menu d’Android, « Sur l’écran d’accueil » de Safari) ; une fois installée, elle le dit. Le bandeau d’installation que Chrome affiche sur téléphone est remplacé par ce bouton.
- **`npm audit` signale 4 failles modérées** dans `glob` et `minimatch`, utilisés par workbox-build. Cet outil ne tourne qu’au build, sur les fichiers du dépôt : sans risque ici. À revoir quand workbox-build les mettra à jour.

## 2026-12-15 — Étape 2, lot 5 : l'IA connaît les vues et le champ « Lien vers une fiche »

- **La création guidée propose des vues** (spec 6.2, point 3) : de 1 à 3 en général, 6 au plus, chacune sur un type de l'espace (un nouveau, ou un type existant proposé). Une vue garde ses réglages : tableau ou galerie, tri, filtres, regroupement, champs masqués, couverture. Le Worker les lit d'après les noms des champs et écarte ce qui ne tient pas (un champ inconnu, une condition qui ne va pas avec le genre du champ, une valeur hors des choix). Comme une vue créée à la main, la date de création est masquée. Sur l'écran de revue, chaque vue se garde, se renomme ou se refuse ; ses réglages se changent ensuite dans l'espace, comme ceux de toute vue.
- **La création guidée propose des champs « Lien vers une fiche »** avec le type visé : un nouveau type de la même proposition (un Jeu et sa Série) ou un type existant. Un lien vers un type que l'IA n'a pas nommé clairement est écarté. Si la personne décoche le type visé, le champ n'est pas créé, et l'écran le dit.
- **Les nouveaux types ont un id dès la proposition**, pour que les liens et les vues puissent les nommer. L'app leur en donne un autre à la création, et `create_space_with_types` l'accepte (`id` de chaque type) : un champ d'un nouveau type peut ainsi viser un autre nouveau type. Les clés des champs et des choix étant refaites d'après les noms finaux, les réglages des vues suivent ces renommages ; ce qui vise un champ décoché disparaît.
- **Le Bibliothécaire remplit les champs « Lien vers une fiche »** avec la référence d'une fiche donnée, du type demandé, jamais une référence inventée ni la fiche elle-même. Il reçoit pour cela, en plus des fiches proches du texte, les fiches des types visés par ces champs (30 au plus, les plus récentes) : « Tears of the Kingdom » se relie à « The Legend of Zelda » même si le texte ne nomme pas la série. Il peut s'appuyer sur ce que tout le monde sait (un jeu et sa série) ; si la fiche visée n'existe pas, le champ reste vide et aucune fiche n'est créée pour cela. La proposition garde le titre des fiches liées, que la revue affiche (« Série : The Legend of Zelda »).
- **Étoffer ne remplit pas ces liens** : il ne s'appuie que sur ce que la base dit de la fiche, et propose déjà des relations. À revoir si le besoin se fait sentir.
- **Pas encore de `create_view`** proposé plus tard par l'IA (spec 8.4) : ce lot couvre la création d'un espace. L'ajout d'une vue à un espace existant viendra avec un lot à venir.
- **Évaluations sur le vrai Gemini** : celle de la création guidée demande aussi une galerie et une fiche par série ; une nouvelle évaluation du Bibliothécaire relie « Tears of the Kingdom » à sa série et laisse « Hollow Knight » sans série. Une poussée qui touche l'IA fait désormais six appels sur le quota gratuit.
- **Quota de la minute et quota du jour sont distingués** : le 429 de Gemini nomme la limite atteinte (`quotaId` contenant `PerMinute` ou `PerDay`, plus un délai d'attente). Pour la minute, l'app répond « Trop de demandes à l'IA en ce moment. Réessaie dans une minute. » (code `rate_limited`, qui garde « Réessayer » en premier) ; pour le jour, ou si la réponse ne le dit pas, le message de quota du jour (`ai_quota`, retour vers 9 h). Le 2026-12-15, ce message est apparu en testant le lot 5 : il ne disait pas quelle limite avait été touchée.
- **Les évaluations s'arrêtent au quota du jour** : dès qu'un appel répond « quota du jour atteint », un fichier (`GEMINI_QUOTA_FLAG`, dans le dossier temporaire du job) le note, et les évaluations suivantes du même job sont sautées sans appeler Gemini. Les fichiers d'évaluation tournent l'un après l'autre pour cela. Le quota de la minute ou une surcharge ne sautent que l'évaluation en cours.
- **Une IA surchargée ou trop lente a son propre message** (code `ai_busy`) : « L’IA est surchargée ou trop lente en ce moment », avec « Réessayer » en premier. Cela couvre les réponses 500, 503 et 504 de Gemini, un appel sans réponse au bout de 90 s, et l’attente de 3 minutes de l’app. Les autres refus gardent « L’IA n’a pas répondu » (`ai_error`), et une réponse mal formée « L’IA a mal répondu ». Le 2026-12-15, la création guidée a affiché « L’IA a mal répondu » sans que l’on sache lequel des cas c’était. Les journaux de la CI montrent que les appels à `gemini-4-hydrogen` prennent de 5 à 48 s, et que beaucoup s’arrêtent à 90 s, y compris sur des prompts inchangés.
- **Les évaluations de la CI ont leur propre clé Gemini** (`GEMINI_EVAL_API_KEY`), créée dans un autre projet Google, donc avec son propre quota gratuit. Le 2026-12-15, les évaluations de trois poussées ont épuisé le quota du jour de l’app avant que la création guidée puisse être testée.
- **L’app passe sur `gemini-3.5-flash-lite`** (variable GitHub `GEMINI_MODEL`), le 2026-12-15. Son quota gratuit est de 15 appels par minute et 500 par jour, contre 5 et 20 pour `gemini-4-hydrogen`. Sur la clé des évaluations, les six évaluations passent avec lui, en 1,5 à 9 s par appel, alors que Hydrogen était souvent surchargé ou coupé à 90 s. Une CI lancée à la main peut essayer un autre modèle pour les seules évaluations (champ `eval_model`).
- **Un banc d’essai compare les modèles Gemini par tâche** (`workers/api/test/bench`, workflow « Model benchmark », à lancer à la main). 17 cas passent par le vrai code de l’app : neuf récits pour le Bibliothécaire, deux espaces pour les questions et deux pour la proposition de la création guidée, deux fiches à étoffer et deux à réécrire. Chaque cas a ses vérifications automatiques ; la page de résultats montre aussi les textes produits à l’aveugle, car la qualité d’une réécriture ou d’une question ne se vérifie pas automatiquement. Il tourne sur la clé des évaluations, pour ne pas toucher au quota de l’app, et reste sous les 20 appels par jour des plus petits quotas gratuits. Une réponse inutilisable compte à part (« Appels qui ont abouti ») et non dans la justesse. Le banc ne refait pas d’essai après une surcharge : le 2026-12-15, `gemini-3.8-flash`, surchargé, a usé ses 20 appels du jour en 8 cas, trois essais chacun. Le 2026-12-16, Hydrogen n’a répondu à aucun des 17 cas (surchargé, ou coupé à 90 s), et 3.8 Flash à 7 seulement (36 vérifications sur 36, 18 s par appel en médiane). Flash Lite reste le seul à répondre presque toujours : 25 cas sur 26, 126 vérifications sur 128, 3,5 s en médiane. En fusionnant plusieurs passages, une vraie réponse n’est jamais remplacée par un appel resté sans réponse.
- **Une note donnée sur une autre échelle est ramenée sur 20** : l’IA recopie « 10/10 » ou « 4 sur 5 » avec son échelle, et l’app la convertit (20, 16) ; un nombre seul reste une note sur 20. Le 2026-12-15, « un 10/10 » était devenu 10/20. Vaut pour le Bibliothécaire et pour Étoffer.
- **Une fiche créée prend le nom officiel de la chose** (« L’Attaque des Titans », pas « SNK ») quand le texte l’abrège de façon connue de tous et sans ambiguïté ; en cas de doute, les mots du texte restent. Une fiche existante nommée autrement dans le texte (abréviation, surnom, titre original) est modifiée, pas recréée. **La phrase de contexte est écrite proprement** : orthographe corrigée, sans onomatopées ni lettres répétées, sans rien ajouter. Demandé par l’utilisateur le 2026-12-15 après « J’ai regardé SNK, meilleur animé du monde mamaaaa un 10/10 ».
- **La réécriture garde la casse des mots de code** (« boolean » reste « boolean » en début de phrase) et n’ajoute pas au texte le titre ou le type de la fiche. Avec `gemini-3.5-flash-lite`, l’évaluation du cours de Java échouait sur « Boolean », et une ligne « Leçon » apparaissait.
- **Importer une sauvegarde** (Réglages → Tes données) : un ZIP de « Tout exporter », ou le dossier `export/<compte>/` de la sauvegarde choisi avec le sélecteur de dossier. L’écran lit d’abord `data.json` et dit ce qu’il contient (espaces, fiches, séances, fichiers joints) ; rien n’est écrit avant le choix du mode.
  - Les lignes reviennent en une seule transaction (`import_backup`) : « Ajouter ce qui manque » n’insère que les lignes absentes (même identifiant), sans rien écraser ; « Remplacer tout » efface d’abord les lignes du compte, son profil excepté. Avant « Remplacer tout », l’app télécharge un export de l’état actuel.
  - Une sauvegarde ne revient que dans le compte qui l’a faite : une seule ligne d’un autre compte, et rien n’est écrit (« Cette sauvegarde vient d’un autre compte »). La fonction tourne avec les droits du propriétaire de la base, car l’app ne peut pas effacer elle-même versions, captures et consommation IA ; elle ne touche que les lignes de l’appelant.
  - Les déclencheurs tournent comme d’habitude : les liens que les contenus mentionnent sont refaits, un doublon est ignoré. Les colonnes calculées (recherche) sont recalculées par la base.
  - Le contenu des fichiers revient ensuite, un par un : un fichier que le stockage a encore est laissé tel quel, un fichier absent de la sauvegarde est nommé à la fin, et sa fiche le garde sans contenu. Un fichier revenu avec sa ligne est retiré de la file de nettoyage du stockage.
  - Le ZIP est lu en entier dans le navigateur : assez pour les volumes actuels ; un très gros export (plusieurs centaines de Mo) se fera plutôt avec le dossier de la sauvegarde.

## 2026-12-16 — Étape 3, lot 1 : compétences, choses à savoir, niveaux

- **Une compétence est une fiche du type système « Compétence »** (spec 10.2) : son titre, ses espaces, son contenu, ses liens et son historique sont ceux de toute fiche. Elle se crée depuis son espace (« Nouvelle compétence »), et n’apparaît pas dans les vues des fiches : elle a sa propre liste, en tête de l’espace, et s’ouvre dans un panneau (spec 6.4). Sur un écran large (1280 px et plus), le panneau se place à droite et la liste reste visible ; plus étroit, il couvre la page. La compétence ouverte est dans l’adresse (`?competence=…`).
- **Les choses à savoir ont leur table** (`skill_items`, spec 10.1) : un libellé, un ordre, cochée ou non avec le jour où elle l’a été. Seule une fiche « Compétence » en a. Elles ne passent pas dans l’historique des versions de la fiche ; elles partent avec elle quand elle est supprimée pour de bon, et restent quand elle est à la corbeille. On les range avec « Monter » et « Descendre » dans le menu de chacune, sans glisser-déposer pour l’instant.
- **Le panneau** montre d’abord le niveau choisi et ce qui est coché (« 3 sur 7 choses à savoir », avec une barre), puis deux sections repliables, une ouverte à la fois : « Choses à savoir » (ouverte d’abord) et « Niveau ». La prochaine étape (6.7) viendra au lot 4, les preuves au lot 3, les prérequis au lot 2. « Ouvrir la fiche » mène à la page de la compétence, qui montre aussi ses choses à savoir et son niveau.
- **Le niveau est celui que la personne choisit** (`fields.level`, avec `level_set_at`, le jour du choix). La suggestion de l’app (règle 8.7) n’est pas stockée : elle est calculée à l’affichage d’après les cases cochées, et apparaît quand elle diffère, avec « Choisir « En cours » ». Les pourcentages sont arrondis au-dessus : 1 sur 4 (25 %) donne « Découverte », 1 sur 3 (34 %) « En cours ». Tout coché sans preuve donne « À l’aise », et l’écran dit qu’il faut une preuve pour « Maîtrisé ». Sans choses à savoir, rien n’est suggéré. Le champ réservé `level_suggested` reste inutilisé.
- **Une preuve est un lien « preuve de » vers la compétence**, depuis une fiche hors de la corbeille. Le Bibliothécaire les proposera au lot 3 ; la base les compte déjà.
- **Le profil IA reprend les niveaux** (spec 8.7), écrits par l’app à chaque appel à l’IA plutôt que stockés : « Niveaux, par espace : - Japonais : Hiragana (en cours), Kanji (découverte) », puis les notes de la personne. Une compétence de deux espaces est listée dans le premier. La partie des niveaux tient en 700 caractères au plus. Les réglages de l’IA la montrent telle que l’IA la lit. La colonne `ai_profile.generated` reste inutilisée.
- **Export et import** : les choses à savoir sont dans `data.json` (table `skill_items`), et dans le Markdown de la compétence, en liste à cocher (« ## Choses à savoir », « - [x] Présentation »). Une sauvegarde importée les ramène avec leur compétence. Le format d’export reste en version 1 : une sauvegarde plus ancienne, sans cette table, se lit comme sans choses à savoir.

## 2026-12-16 — Étape 3, lot 2 : prérequis, arbre et chemin, objectifs

- **Les liens sont ceux de toute fiche** (spec 5) : « A est un prérequis de B », « A fait partie de B », et un objectif « en rapport avec » une compétence. Ils se font dans le panneau de la compétence, section « Liens » (« Cette compétence… demande d’abord… / débloque… / fait partie de… / contient… / sert l’objectif… »), ou depuis la page de la fiche comme avant. Une boucle de prérequis ou de parties reste refusée par la base, avec une phrase.
- **Le chemin** (spec 6.4) range les compétences de l’espace dans l’ordre de leurs prérequis, la première créée d’abord sinon. Une compétence qui a des parties ouvre une « unité » (« Unité 1 · Kana »), suivie de ses parties ; elle n’est une étape elle-même que si elle a ses propres choses à savoir, mais la bannière de l’unité ouvre aussi son panneau (pour la relier à un objectif, par exemple). Une unité est un cadre : sa bannière en haut, ses parties dedans ; une compétence qui suit une partie sans faire partie de l’unité vient après le cadre (ajouté après le test de l’utilisateur, qui croyait Katakana dans « Kana »). Les ronds prennent la couleur de leur niveau, du gris au vert vif (la maquette « Espace Japonais »). La bulle « Tu en es là » se pose sur la dernière compétence travaillée : une chose à savoir cochée, un niveau choisi ou une preuve liée, le plus récent des trois.
- **L’arbre** est dessiné avec React Flow (`@xyflow/react`, spec 11), chargé seulement quand on l’affiche (environ 87 Ko compressés). Une compétence se place sous ses prérequis et sous celle dont elle fait partie ; flèches pleines pour les prérequis, pointillés pour les parties. Rien ne se déplace à la main : la disposition est calculée, et les liens se font dans le panneau. Un clic sur un rond ouvre son panneau (React Flow coupe les clics sur un nœud qu’on ne peut ni sélectionner ni déplacer : le nœud les rétablit).
- **Chemin ou arbre** : l’espace s’ouvre sur le chemin quand les prérequis forment une seule ligne, sur l’arbre s’il y a des branches ou des compétences d’autres espaces. « Chemin | Arbre » permet de changer, et le choix est gardé pour l’espace sur l’appareil.
- **Compétences partagées** (annexe A5) : une compétence reste dans son espace. Quand elle est le prérequis d’une compétence d’un autre espace, ou l’inverse, l’arbre de chacun des deux espaces la montre en transparence, avec le nom de son espace ; un clic l’ouvre dans son espace. Le chemin ne les montre pas. Ranger une compétence dans deux espaces reste possible depuis sa fiche.
- **Les objectifs** sont des fiches du type système « Objectif » (spec 10.2) : un titre, un statut (ouvert, atteint, abandonné) et une date visée facultative, sans compte à rebours ni alerte (P2). « Nouvel objectif » en crée un depuis l’espace et ouvre sa page, où se changent le statut et la date. L’espace les liste sous le chemin ; une compétence les relie depuis son panneau.
- **L’écran d’un espace** (spec 7, ajusté après le test de l’utilisateur) : dès qu’un espace a une compétence ou un objectif, il montre en tête le chemin (ou l’arbre), puis les objectifs, puis ses fiches et leurs vues, avec « Nouvelle compétence » comme action principale et « Nouvelle fiche » dans la section des fiches. Un espace sans compétence ni objectif garde ses fiches en tête, avec un encadré « Compétences et objectifs » pour commencer. Écart avec la spec, qui range fiches et séances dans « Plus » : l’utilisateur les trouvait trop cachées. « Séances » est un bouton visible à côté de « Plus », qui ne garde que les réglages de l’espace. Le tableau de bord de l’espace viendra avec l’étape 6.
- **La liste des compétences du lot 1 disparaît** : le chemin et l’arbre la remplacent. La progression (« 3 sur 7 choses à savoir ») reste dans le panneau.
- **Une compétence qui a des parties compte leurs choses à savoir** (demandé par l’utilisateur après son test) : la suggestion de niveau de « Kana » applique la règle 8.7 aux choses à savoir de Kana et de toutes ses parties, à toute profondeur (« En cours (4 sur 10 cochées, avec ses parties) »), et compte leurs preuves. Le panneau et la bannière de l’unité dans le chemin montrent cette progression d’ensemble. Le niveau ne change jamais tout seul : il reste celui que la personne choisit.

## 2026-12-16 — Étape 3, lot 3 : l’IA et les compétences

- **La création guidée propose des compétences** (spec 6.4, annexe A2) : quand le thème s’apprend, l’IA ajoute à sa proposition une liste de compétences, chacune avec ses choses à savoir, la compétence dont elle fait partie et celles qui viennent avant. Le Worker garde au plus 12 compétences et 15 choses à savoir par compétence, enlève les doublons de titre, et retire un lien vers une compétence inconnue, vers elle-même ou qui ferait une boucle. Pour un jeu, un film ou une collection, la liste reste vide. Les compétences ne sont jamais proposées comme un type.
- **L’écran de relecture** montre chaque compétence sur une ligne (« Partie de « Kana » · Après « Hiragana » · 2 choses à savoir »), avec son titre modifiable et une case par chose à savoir. Retirer une compétence retire aussi les liens qui la visaient. Seules de nouvelles compétences sont créées dans le nouvel espace : la création guidée ne reprend pas une compétence d’un autre espace. Les choses à savoir sont créées non cochées, et le niveau à 0.
- **Le Bibliothécaire propose des preuves et des cases** (annexe A1) : il voit les compétences des espaces actifs (30 au plus), avec leurs choses à savoir non cochées (15 au plus par compétence), sous des références courtes (k1, k1.2). Une preuve relie la séance à la compétence, avec une note courte facultative (« Em7 → G ») ; une case cochée garde la séance comme preuve de la chose à savoir. Cocher une chose à savoir ajoute aussi la preuve pour sa compétence, si l’IA ne l’a pas proposée. Au plus 6 preuves et 20 cases par capture.
- **À la relecture, les cases d’une même compétence tiennent sur une ligne** (« Cocher dans « Katakana » : « présentation » et « règles » »), pour ne pas allonger la liste ; on les accepte ou les refuse ensemble.
- **Preuves et cases suivent le réglage « Relier »** (spec 8.4, qui les range sur la même ligne) : automatiques si les liens le sont, à valider sinon. Le libellé du réglage devient « Relier, ajouter une preuve, cocher une chose à savoir ». Annuler retire la preuve ou décoche la case (et remet la preuve d’avant).
- **Les preuves s’affichent sur une frise** dans le panneau de la compétence, section « Preuves » : du plus récent au plus ancien, avec le jour de la séance, la note et un extrait. Une preuve se retire d’un clic. Dans la liste des choses à savoir, une case cochée par une séance mène à cette séance.
- **Les difficultés notées dans une séance** sont gardées dans un champ texte long « Difficultés » des séances (une ligne par difficulté, 3 au plus), ajouté aux types « Séance » existants. La règle 6.7 (lot 4) s’en servira ; elles se lisent et se corrigent sur la page de la séance.

## 2026-12-16 — Étape 3, lot 4 : la prochaine étape

- **Une idée à la fois, calculée par l’app sans IA** (spec 6.7), à partir de ce qu’elle lit déjà : les compétences, leurs choses à savoir non cochées, leurs liens et les séances. Elle s’affiche en haut d’« Aujourd’hui » (« Une idée pour la suite ») et dans le panneau d’une compétence (« Prochaine étape », sous le niveau et la progression).
- **La règle, dans l’ordre** :
  1. la prochaine chose à savoir non cochée. Sur « Aujourd’hui », on part de la compétence travaillée en dernier (celle de la bulle « Tu en es là »), puis on suit le chemin, et on revient à son début s’il le faut. Dans le panneau d’une unité sans choses à savoir à elle, c’est la prochaine de ses parties, dans l’ordre du chemin ;
  2. une difficulté notée dans une séance des 14 derniers jours (la plus récente d’abord). Dans le panneau, seulement celles des séances qui prouvent la compétence ;
  3. une suggestion de niveau différente du niveau choisi (règle 8.7).
- **Deux règles de la spec attendent ce qu’elles lisent** : les choses à savoir « en cours » (les cases d’une grille, avec une durée estimée) et les idées notées « pour la suite » dans une fiche. L’app n’a encore ni l’un ni l’autre. Les leçons d’une playlist importée attendent aussi l’import des playlists.
- **Sur « Aujourd’hui », l’espace actif en dernier passe en premier** : celui de la dernière séance racontée ou de la dernière compétence travaillée. Les espaces archivés sont laissés de côté. Trois idées au plus ; « Autre idée » passe à la suivante, puis revient à la première.
- **Un seul bouton par idée**, qui agit au lieu de seulement mener ailleurs : « C’est vu » coche la chose à savoir, « Passer à « … » » choisit le niveau suggéré, « C’est réglé » écarte la difficulté. Le nom de la compétence (ou la date de la séance) est un lien vers elle. Sur « Aujourd’hui », ce bouton est secondaire : l’action principale de l’écran reste « Qu’as-tu fait ? ». Dans le panneau, c’est l’action principale.
- **« Pas maintenant »** masque l’idée jusqu’au lendemain. **« C’est réglé »** écarte une difficulté pour de bon, sans toucher à la séance, qui garde ce qui a été noté. Ces choix et le réglage « Proposer une idée pour la suite » (Réglages, carte « Prochaine étape ») sont gardés avec le compte (`user_settings.ui.next_step`), donc valables sur tous les appareils. Les choix qui ne comptent plus s’effacent tout seuls (un « Pas maintenant » d’un autre jour, une difficulté écartée il y a plus de 14 jours).
- **Quand aucune règle ne s’applique**, la carte d’« Aujourd’hui » disparaît, et le panneau dit « Tout est coché, rien ne presse ici. ». Désactivée, la prochaine étape disparaît des deux.

## 2026-12-17 — Étape 3, lot 5 : le parcours du Coach

- **« Proposer un parcours »** (spec 6.4, rôle Coach, mode `base_general`) est un bouton du panneau d’une compétence, sous la prochaine étape. Il ouvre une fenêtre « Parcours pour « … » » : une phrase d’introduction, puis des étapes numérotées, chacune avec un intitulé et un conseil concret (quoi faire, combien de temps, à quel rythme).
- **Ce que le Coach lit** : la compétence, son espace, son niveau, ses notes, ses choses à savoir (cochées ou non), ses parties et prérequis, les 6 dernières séances qui la prouvent avec leurs difficultés, et le profil IA. Il peut ajouter ce qu’il sait (mode `base_general`) : la fenêtre porte l’étiquette « 🧠 Connaissance générale », et chaque étape qui vient de ce que sait l’IA la porte aussi (spec 8.3). Une chose à savoir nouvelle vient toujours de là.
- **Le Worker vérifie la réponse** : au plus 8 étapes, dont 5 choses à savoir nouvelles ; une étape sur une chose déjà cochée, en double ou vide est retirée ; une référence inventée est relue d’après son intitulé ; un intitulé nouveau qui existe déjà devient l’étape de la chose à savoir existante. Un parcours sans étape est une mauvaise réponse.
- **Rien n’est enregistré sans « Garder ce parcours »**. Les choses à savoir nouvelles ont chacune une case, cochée d’avance, pour l’ajouter ; « Ranger tes choses à savoir dans l’ordre du parcours » (cochée d’avance) met les choses cochées d’abord, comme avant, puis celles du parcours dans son ordre, puis les autres. La prochaine étape suit alors le parcours.
- **Le dernier parcours de chaque compétence est gardé sur l’appareil** : rouvrir la fenêtre le montre sans redemander à l’IA (le quota gratuit est petit), avec sa date. « Proposer un autre parcours » en demande un nouveau. Il n’est pas dans la base ni dans l’export : c’est une proposition, pas une donnée.
- **« Copier dans les notes de la compétence »** (demandé par l’utilisateur après le déploiement) ajoute le parcours à la fin des notes de la fiche de la compétence : un titre « Parcours du Coach, <date> », l’introduction, puis la liste numérotée des étapes, l’intitulé en gras suivi du conseil, et « (🧠 Connaissance générale) » sur les étapes qui viennent de ce que sait l’IA. Les conseils sont ainsi dans la base, la recherche et l’export. Rien d’autre ne change (ni choses à savoir, ni ordre) ; l’historique des versions garde l’état d’avant.
- **Une quatrième évaluation sur le vrai Gemini** (`npm run eval:coach`, un appel par push qui touche l’IA) : pour « Changements d’accords », où C → G est cochée et Em7 → G bloque, le parcours doit passer par Em7 → G dans ses 3 premières étapes, ne jamais reprendre C → G, et donner un conseil à chaque étape.

## 2026-12-17 — Étape 4, lot 1 : la Mémoire

- **On pose la question dans la palette « Chercher »** (Ctrl+K) : dès qu’on a tapé quelque chose, une option « Demander à l’IA : « … » » s’ajoute aux résultats. Elle vient en dernier, sauf si le texte finit par « ? » : elle passe alors en premier, et Entrée pose la question. La palette montre ensuite la question, ce que fait la Mémoire, puis la réponse ; une flèche ramène à la recherche, avec le texte tapé.
- **Une boucle d’outils, 6 appels au plus** (spec 8.6) : chercher des fiches par mots, lire une fiche en entier (champs, notes, liens, choses à savoir), lister les séances (par espace et par dates), lire l’arbre des compétences d’un espace, chercher dans le texte des fichiers. Au-delà de 6, le Worker interdit les outils au dernier appel : l’IA répond avec ce qu’elle a lu. Chaque appel à Gemini compte dans « Usage de l’IA » (« Questions (Mémoire) »). `read_repo_file` attend l’import des dépôts GitHub (lot 3).
- **Les étapes arrivent au fil de l’eau, la réponse d’un bloc** (écart à la spec 8.6, qui dit « streaming ») : le Worker envoie une ligne par événement (« Je cherche « katakana »… », « Je lis « Katakana »… »), puis la réponse entière quand elle est prête. Faire défiler la réponse mot à mot demanderait d’autres appels à Gemini, pour un gain faible sur une réponse de quelques phrases.
- **Les sources sont citées par des références courtes** : l’IA ne voit que `e1`, `e2`… pour les fiches et `p1`, `p2`… pour les pages des fichiers, et écrit `[[e1]]` après chaque fait. L’app en fait des pastilles cliquables qui ouvrent la fiche, ou le fichier à la bonne page. Une référence que l’IA n’a pas reçue est retirée de la réponse. La Mémoire voit tous les types, ceux du système (Séance, Compétence…) compris.
- **Deux modes** (spec 8.3) : « 📚 Ta base » par défaut, où l’IA ne répond qu’avec ce qui est noté et dit « Je ne trouve rien là-dessus dans ta base. » sinon ; « Élargir à la connaissance générale » repose la question en mode `base_general`, étiqueté « 🧠 Ta base et la connaissance générale », où chaque phrase qui vient de ce que sait l’IA commence par « 🧠 ». La recherche sur le web viendra plus tard.
- **Rien n’est enregistré** : ni la question, ni la réponse (seul l’usage de l’IA est compté). Les erreurs (quota, IA surchargée, mauvaise réponse) arrivent comme dernier événement, avec les mêmes messages qu’ailleurs, et « Réessayer » repose la question.
- **Une cinquième évaluation sur le vrai Gemini** (`npm run eval:memory`, sept appels au plus) : « Qu’est-ce que je n’ai pas encore vu en katakana ? », sur une base où la compétence Katakana a « présentation » cochée et « règles de katakanisation » non ; la réponse doit parler de katakanisation et citer la fiche Katakana.

## 2026-12-17 — Étape 4, lot 2 : le connecteur pour Claude

- **La connexion passe par le serveur OAuth 2.1 de Supabase Auth** (choix laissé ouvert par la spec 9). Il est gratuit, en bêta publique, et prend en charge l’enregistrement dynamique des clients, que Claude utilise. Le jeton que reçoit Claude est celui du compte, avec en plus l’identifiant du client OAuth (`client_id`). Ses requêtes passent donc par la RLS, exactement comme celles de l’app. La page de consentement est dans l’app (`/oauth/consent`). Elle dit ce que Claude pourra faire, et vers quelle adresse la réponse part.
- **Le serveur MCP est une route `/mcp` du Worker `api`** (écart au dossier `workers/mcp` de la spec). Il n’y a qu’un déploiement, une configuration et une limite de débit à part (60 requêtes par minute et par compte). Le transport est le HTTP standard (Streamable HTTP), sans session ni flux SSE : chaque requête reçoit sa réponse en JSON. Le Worker publie aussi `/.well-known/oauth-protected-resource`, qui indique à Claude où se connecter. Un test fait parler le Worker avec le client MCP officiel.
- **Les outils** : en lecture, `search`, `get_entry`, `list_spaces` (avec les types et leurs champs), `get_space_overview`, `list_sessions`, `get_skill_tree`, `get_skill`, `get_profile` et `search_sources`. En écriture, `log_session`, `propose_changes` et `apply_proposals`. Il n’y a aucun outil de suppression. `list_trainings` attend l’étape 5 et `get_transcript` le lot 4. Claude reçoit les vrais identifiants et un lien vers l’app pour chaque fiche, qu’il cite.
- **Ce que Claude écrit** :
  - `log_session` range la séance tout de suite (spec 8.4). C’est une capture d’origine `mcp`, datée d’aujourd’hui à l’heure de Paris si Claude ne donne pas la date.
  - `propose_changes` vérifie tout avant de rien enregistrer : type et champs connus, valeurs acceptées, pas de fiche du même titre, preuves à partir d’une séance. En cas de problème, Claude reçoit la liste des erreurs, et rien n’est proposé.
  - Les propositions attendent. Avec une séance, elles s’affichent aussi avec elle dans l’app. Sans séance, celles qui n’ont pas été décidées en une semaine sont effacées.
  - `apply_proposals` applique seulement les propositions de Claude encore en attente. Il les applique dans l’ordre du Bibliothécaire.
- **Les liens que Claude propose sont « liée à » ou « mentionne »**, comme ceux du Bibliothécaire. Les prérequis et « fait partie de » restent dans l’app, qui vérifie qu’un lien ne fait pas de boucle. L’aperçu d’un lien entre deux fiches s’intitule « A → B ».
- **Traçabilité** : une fiche changée avec le jeton de Claude garde une version avec l’acteur `ai_mcp`, que le changement passe par `apply_proposals` ou non. L’historique l’affiche « par Claude ».
- **Retirer l’accès** (Réglages, « Connecteur Claude ») révoque le consentement et ferme les sessions de Claude. Un jeton déjà donné resterait valable jusqu’à une heure. Pour cette raison, le Worker demande aussi au serveur Auth si la session existe encore : l’accès s’arrête tout de suite.

## 2026-12-17 — Étape 4, lot 3 : sources

- **Les PowerPoint sont lus dans le navigateur avec fflate** (la spec 8.8 dit JSZip) : fflate sert déjà aux sauvegardes, et fait la même chose. Une diapositive donne une page : son texte, puis « Notes : » et les notes de l’orateur. Les diapositives suivent l’ordre de la présentation, pas les noms de leurs fichiers. Le numéro de diapositive est laissé de côté. La recherche et la Mémoire disent « diapositive 3 » (« diapo. 3 » sur une pastille) au lieu de « page 3 ». Les TXT et Markdown restaient indexés tels quels depuis l’étape 1.
- **Un repo GitHub est lu par le navigateur, quand il rafraîchit le détail du lien** : en plus de la description et des langages, il garde l’arborescence (2 000 chemins au plus) et le README de la racine (30 000 caractères au plus) dans `link_previews`. Le README n’entre pas dans la recherche des fiches : il parlerait plus fort que les notes de l’utilisateur. Un détail gardé avant ce lot, sans arborescence, est relu tout seul à l’ouverture de la fiche.
- **La Mémoire et Claude lisent un fichier d’un repo à la demande** (`read_repo`, `read_repo_file`), par `raw.githubusercontent.com` sur la branche par défaut. Seuls les repos d’un champ « Repo GitHub » de la base sont lus, et seulement les chemins de leur arborescence (sauf si elle était tronquée). Un fichier binaire ou introuvable est refusé ; un texte long est coupé (12 000 caractères pour la Mémoire, 50 000 pour Claude). Rien n’est stocké.
- **Une playlist YouTube devient une Source et des fiches « Leçon vidéo »** : la Source (genre « Playlist YouTube », avec l’adresse de la playlist), et une fiche par vidéo, « fait partie de » la Source, avec trois champs : Vidéo, Ordre, Vue. Le type « Leçon vidéo » est créé au premier import, comme un type de l’utilisateur (il peut le modifier), avec une galerie « Leçons vidéo » triée par ordre dans l’espace. Importer de nouveau ajoute seulement les nouvelles vidéos et met à jour l’ordre ; une leçon vue le reste. Les vidéos privées ou supprimées sont laissées de côté, et une playlist est lue jusqu’à 500 vidéos.
- **Le Worker lit la playlist, le navigateur l’importe** : la clé de l’API YouTube Data reste un secret du Worker (`YOUTUBE_API_KEY`, facultatif, passé par la CI comme la clé Gemini), et l’import passe par une fonction de la base (`import_playlist`), sous la RLS. La lecture compte dans la limite de débit des appels à l’IA. Sans clé, l’app dit que l’import n’est pas configuré.
- **La prochaine étape propose la leçon suivante** de chaque playlist de l’espace, juste après la prochaine chose à savoir : la première non vue, dans l’ordre. « C’est vue » la coche ; « Ouvrir la leçon » ouvre sa fiche, avec la vidéo. Le panneau d’une compétence ne la propose pas : une playlist n’est liée à aucune compétence.

## 2026-12-20 — Étape 4, lot ajouté : un parcours construit depuis une source

- **Ce que lit l’IA** : les leçons d’une playlist (titre et description de chaque vidéo) et les pages des fichiers lus de la fiche (PDF, PowerPoint, texte). Elle lit aussi les compétences déjà là dans l’espace, avec leurs choses à savoir, pour compléter l’arbre au lieu d’en faire un second. Pour une playlist, elle ne voit donc ni l’image ni le son des vidéos : faire regarder les vidéos par Gemini n’est pas fait, le coût sur le quota gratuit reste à mesurer.
- **Une leçon ou une page est un morceau de 2 500 caractères au plus.** Une source de plus de 100 000 caractères est lue en parties (5 au plus), chacune par un appel, en parallèle. Un dernier appel réunit les propositions. Au-delà de 5 parties, la fin de la source n’est pas lue, et la relecture le dit.
- **Le parcours a deux niveaux : des chapitres, puis des compétences fines** (retour de l’utilisateur au premier essai, où une playlist de 120 leçons avait donné 6 grosses compétences de 12 choses à savoir). Un chapitre suit une grande partie de la source ; c’est une unité, sans chose à savoir à elle. Dans chaque chapitre, une compétence par leçon ou par groupe de 2 à 4 leçons, avec 2 à 8 choses à savoir. La limite passe de 20 à 80 compétences, chapitres compris. La relecture montre chaque chapitre suivi de ses compétences, en retrait, et l’espace s’ouvre sur la première compétence qui a des choses à savoir. Au deuxième essai, demandés seulement par la consigne, les chapitres ne sont pas venus : l’IA enchaînait les compétences par des prérequis. Ils sont donc imposés par la forme de la réponse (des chapitres, chacun avec ses compétences), que le Worker remet à plat ; un chapitre d’une seule compétence devient cette compétence. Pour la réunion des parties d’une longue source, les références de chaque partie sont préfixées (p2k3), sans quoi toutes les parties avaient leur « k1 ».
- **Le Worker vérifie la réponse, sans rien créer.** Il remplace les repères de l’IA (L1, P3, s2, k1…) par les fiches, fichiers et compétences réels. Une compétence proposée qui porte le nom d’une compétence déjà là devient cette compétence. Une ressource inconnue est retirée : la chose à savoir est alors marquée « hors source ». Les doublons sont enlevés.
- **La ressource d’une chose à savoir** est gardée dans `skill_items` : la fiche (`resource_entry_id`), et pour un fichier, le fichier et la page. Une leçon supprimée pour de bon retire la ressource (`on delete set null`) ; une leçon mise à la corbeille la cache. Dans le cas du fichier, la clé étrangère est vérifiée en fin de transaction : l’import d’une sauvegarde insère les choses à savoir avant les fichiers.
- **La description d’une vidéo devient le contenu de sa leçon**, à l’import d’une playlist. Importer de nouveau remplit les leçons sans notes, et ne touche pas à celles que l’utilisateur a écrites. C’est ce qui donne à l’IA de quoi lire : une playlist importée avant ce lot est à importer de nouveau.
- **La relecture** reprend la création guidée : chaque compétence est cochée par défaut et peut être renommée ; chaque chose à savoir peut être décochée ou renommée. Une compétence déjà là est marquée « déjà là » et garde son nom. Déplacer une compétence dans l’arbre se fait ensuite dans l’espace, comme pour toute compétence, plutôt que dans la relecture. Le plan disait « tu retires, renommes ou déplaces » ; le déplacement a été laissé à l’arbre, qui le fait déjà.
- **La création passe par une fonction de la base** (`apply_source_path`), en une transaction. Une nouvelle compétence est reliée à la source par « lié à ». Une chose à savoir déjà là (même texte) n’est pas ajoutée deux fois. Un lien qui ferait une boucle est laissé de côté au lieu de tout annuler.
- **La prochaine étape montre la ressource** : la chose à savoir proposée dit où l’apprendre et ouvre la leçon ou la page. Quand une leçon est marquée vue, ses choses à savoir non cochées passent en tête : « Tu as vu « … » : tu sais maintenant cette chose à savoir ? », avec « Je le sais ». Rien n’est coché tout seul. La leçon suivante de la playlist n’est pas proposée en plus quand la chose à savoir proposée y mène déjà.
- **« Construire un parcours »** est dans le menu « ⋯ » de toute fiche qui a une playlist ou un fichier lu. Sur une Source, un bouton le montre aussi sous le titre.
- **Claude (connecteur MCP) ne voit pas encore les ressources** des choses à savoir : à ajouter si le besoin se présente.

## 2026-12-21 — Étape 4, lot ajouté : plusieurs ressources par chose à savoir

- **Une chose à savoir peut avoir jusqu’à 3 ressources** (une leçon, un fichier, une page), dans l’ordre : la principale d’abord. Elles sont gardées dans une table à elles, `skill_item_resources`, qui remplace les trois colonnes de ressource de `skill_items` (lot précédent). La migration recopie les ressources déjà là dans la table, puis retire les colonnes. Une leçon ou un fichier supprimé pour de bon retire ses ressources ; une leçon à la corbeille les cache.
- **Un parcours peut être étendu par une autre source** (retour de l’utilisateur : des PDF d’exercices ou de leçons complémentaires, ajoutés plus tard). L’IA voit les choses à savoir déjà notées de chaque compétence, avec un repère (s1.1, s1.2…), 40 au plus par compétence. Une chose à savoir de sa réponse qui en nomme une par son repère, ou qui porte le même texte (sans tenir compte des majuscules), ajoute ses ressources à celle-ci au lieu d’en créer une seconde. Une ressource déjà là n’est pas ajoutée deux fois. Le reste ne change pas : de nouvelles compétences et choses à savoir peuvent s’ajouter à côté.
- **La relecture** montre ces lignes comme « Ajouter à « … » (déjà là) », avec les ressources ajoutées ; elles se décochent comme les autres mais ne se renomment pas. Le résumé compte à part les choses à savoir qui reçoivent des ressources.
- **La prochaine étape et le panneau de la compétence montrent toutes les ressources** : « À voir dans » en cite deux au plus, puis « et N autres ressources ». Une chose à savoir dont une ressource est vue passe en tête, comme avant.
- **Les sauvegardes** contiennent la nouvelle table. Une sauvegarde faite avant ce lot s’importe toujours, mais sans les ressources des choses à savoir.
- **Claude (connecteur MCP) ne voit toujours pas les ressources** : inchangé.

## 2026-12-21 — Étape 4, lot 4 : transcription des cours MP4

- **Seul le son quitte l’appareil.** Le navigateur trouve la piste son du MP4 et en découpe les trames (AAC, avec un en-tête ADTS ajouté à chacune, ou MP3) par morceaux de dix minutes. Il décode chaque morceau et l’envoie en WAV, mono, 16 bits à 16 kHz, soit 19 Mo pour dix minutes. La vidéo n’est ni envoyée ni gardée : la personne la regarde dans son propre lecteur, aux temps affichés. Un fichier n’est jamais lu en entier en mémoire.
- **Pourquoi du WAV, et pas le son compressé tel quel** : un flux AAC (ADTS) ou MP3 n’écrit pas sa durée. Gemini l’estime d’après les premières trames et s’arrête là : à la première évaluation, un morceau de 40 s n’a été transcrit que sur 27 s. Un WAV donne sa durée exacte ; 16 kHz est la qualité à laquelle Gemini écoute de toute façon. Décoder dans le navigateur a été vérifié dans Edge : le morceau de 40 s est décodé en entier.
- **Formats acceptés** : .mp4, .m4v, .mov et le son seul .m4a, avec un son AAC ou MP3 (la grande majorité des cours enregistrés). Un son Opus, un fichier sans son ou un fichier qui n’est pas un MP4 est refusé avec la raison. Une vidéo déposée sur une fiche ou choisie dans « Ajouter un fichier » est transcrite au lieu d’être refusée.
- **Le Worker passe par l’API Files de Gemini** plutôt que d’envoyer le son en base64 dans la requête : encoder 10 Mo en base64 dépasserait les 10 ms de calcul du plan gratuit de Cloudflare. Le morceau est envoyé, Gemini le prépare, la transcription est demandée, puis le fichier est supprimé chez Gemini (il le serait de toute façon au bout de 48 h). Morceau de 24 Mio et 11 minutes au plus ; seul le WAV est accepté.
- **Le modèle est celui de l’app** (`GEMINI_MODEL`, Flash Lite). L’évaluation de la CI transcrit un cours synthétique de 74 s en deux morceaux, vérifie la langue, des mots-clés et les temps (à 8 s près), et liste dans un avis les modèles de la clé qui parlent d’audio, pour en choisir un autre si Flash Lite transcrit mal.
- **Le titre de la fiche est donné comme sujet du cours** (200 caractères au plus), pour que les termes s’écrivent juste : à la deuxième évaluation, la voix française qui dit « hiragana » sans h a été transcrite « ririgana ».
- **Les temps sont approximatifs** : Gemini rend des temps MM:SS depuis le début du morceau ; le Worker les décale, les borne au morceau, les trie et retire les lignes vides ou répétées.
- **Une transcription se fait morceau par morceau et se reprend.** Chaque morceau est enregistré dès qu’il est transcrit (`save_transcript_part`, qui remplace ce qui suit le début du morceau : le refaire ne double rien). Un morceau qui échoue (quota, Gemini surchargé) s’arrête là, avec « Réessayer ». Un onglet fermé arrête la transcription (le navigateur prévient avant) : la fiche affiche « Transcription interrompue à 20:00 sur 1:05:00 » et « Reprendre », qui redemande le fichier et vérifie que c’est le même enregistrement (même durée, à 2 s près). Une transcription à la fois, pour tout l’onglet ; les suivantes attendent.
- **Ce qui utilise les transcriptions** : la recherche (un moment, au plus 3 par transcription, s’ouvre sur la fiche à sa ligne), la Mémoire (des moments cités [[m1]]), le connecteur pour Claude (`search_sources` rend les moments, `get_entry` liste les transcriptions, et un nouvel outil `get_transcript` lit une transcription par tranches de 400 lignes), et « Construire un parcours » (une fiche transcrite peut servir de source ; une chose à savoir peut renvoyer à un moment, « cours.mp4, 12:34 »).
- **Les sauvegardes** contiennent les transcriptions et leurs lignes. Une transcription n’est pas versionnée et ne passe pas par la corbeille : elle part avec sa fiche supprimée pour de bon, ou seule après confirmation.

## 2026-12-21 — Étape 4, lot 5 : pont vers Gemini Notebook

- **Le lien d’un espace vers son carnet** est une colonne de `spaces` (`notebook_url`), réglée dans « Réglages de l’espace », et non un champ de fiche : un espace n’a pas de champs. C’est une adresse https sans espace, de 2 000 caractères au plus ; l’app ne vérifie pas que c’est bien une adresse de Gemini Notebook, dont le nom de domaine pourrait changer. L’espace affiche alors un bouton « Gemini Notebook » à côté de « Séances ». Une fiche, elle, se relie à son carnet par un champ « Lien Gemini Notebook » (genre `notebook_link`), qui existait déjà.
- **Le format de l’export est le Markdown** : Gemini Notebook (ex-NotebookLM) accepte les fichiers .md comme source, avec 500 000 mots au plus par source. Le PDF n’est donc pas nécessaire (point « à vérifier » de la spec, 8.9 et 16.5).
- **Le fichier est fait pour être lu par l’IA du carnet** plutôt que pour être réimporté : un titre, une phrase qui dit d’où il vient, puis chaque fiche sous un titre de niveau 2. Les champs remplis sont en liste (« Note : 14/20 »), puis viennent les notes, les titres décalés de deux niveaux. Pour une compétence suivent ses choses à savoir (« acquise » ou « à apprendre »), puis les transcriptions des enregistrements, ligne par ligne avec leur temps. Il n’y a pas d’en-tête YAML ni d’identifiant. Une mention @ reste un nom ; un champ « Lien vers une fiche » donne le titre de la fiche. Les fichiers joints sont seulement nommés : PDF et PPTX s’ajoutent au carnet comme sources à part, Gemini Notebook les lit mieux tels quels.
- **On choisit les fiches** depuis le menu « ⋯ » d’un espace : ses fiches et ses compétences, groupées par type et toutes cochées au départ, avec « Tout cocher » ou « Tout décocher ». Les séances, objectifs et sources ne sont pas proposés : ce que l’on révise, ce sont les notions. Depuis le menu « ⋯ » d’une fiche, l’export donne cette fiche seule, enregistrée d’abord si elle était en cours de saisie. Le fichier est fait dans le navigateur et porte le nom de ce qu’il contient : « Japonais (DamdiPedia).md », que le carnet affiche comme titre de la source.
- **Le retour** (« examen blanc du chapitre 3 sur Gemini Notebook : 14/20 ») passe par la capture, comme toute séance : le Bibliothécaire en fait une séance de l’espace, avec sa note, et une preuve pour la compétence. Une évaluation de la CI le vérifie avec le vrai Gemini.
- **Claude (connecteur MCP)** voit le lien du carnet de chaque espace dans `list_spaces` (`gemini_notebook_url`).

## 2026-12-21 — Étape 5, lot 1 : l’écran d’entraînement, la lecture des kana sans IA, le bilan

- **Le découpage de l’étape 5** suit l’ordre de l’annexe A7 : d’abord ce qui marche sans IA (la lecture des kana), puis les entraînements générés par l’IA avec les défis pratiques auto-évalués, puis la correction par l’IA (réponses ouvertes et photos), enfin les exercices importés en PDF.
- **Sans IA, l’app sait lire les kana.** Elle tire des choses à savoir d’une compétence les mots écrits seulement en kana (« ア », « ア (a) », « カ キ ク », « ありがとう ») : un exercice par mot, celles qui ne sont pas cochées d’abord, dans un ordre au hasard. La table de lecture est celle de Hepburn ; la correction accepte aussi Kunrei (« si », « tu », « hu »), les doubles consonnes après っ, ー comme voyelle doublée, les voyelles longues écrites « ou », « oo » ou avec un macron (ō), et ignore majuscules, espaces, tirets et apostrophes. Elle compare des chaînes : aucun appel à l’IA (critère A7).
- **« S’entraîner » ne paraît, pour l’instant, que dans le panneau d’une compétence dont les choses à savoir contiennent des kana.** On choisit le nombre d’exercices (5, 10 ou 20, au plus ce que les choses à savoir donnent). Le titre de l’entraînement est « Lecture : <compétence> ». Les autres compétences recevront le bouton avec la génération par l’IA (lot 2).
- **Un entraînement est une fiche du type système « Entraînement »**, dans l’espace du panneau, qui mentionne la compétence visée ; elle n’apparaît pas dans les listes de l’espace, comme les autres types système. Ses exercices sont dans la table `training_items` de la spec (10.1), avec ce qui est attendu, les choses à savoir visées, la réponse et le résultat. Le score est un pourcentage : le champ « Score » du type gagne l’unité « % » (comptes existants et nouveaux).
- **Rien ne se perd** : chaque réponse est gardée aussitôt. En quittant, l’entraînement attend ; sa fiche propose « Reprendre l’entraînement ». « Je ne sais pas » montre la réponse et compte l’exercice comme passé. Un exercice non répondu à la fin compte aussi comme passé.
- **La fin** (`finish_training`) garde le score et crée d’office une séance du jour dans les espaces de l’entraînement : « Entraînement <titre> : 8 sur 10 justes. », avec une mention de l’entraînement et la durée depuis son début (inconnue au-delà de 3 heures, s’il a été repris plus tard). Une réponse juste vaut 1, une réponse « presque » ½ (lot 3). On annule la séance en la mettant à la corbeille. Une fois fini, les exercices ne changent plus.
- **Le bilan** montre le score, puis, cochées par défaut (comme en 6.1) : une preuve pour la compétence, avec le score comme note, et « Cocher » chaque chose à savoir pas encore cochée dont tous les exercices sont justes. « Garder » (ou « Ne rien garder ») l’enregistre une seule fois (`review_training`) ; la séance sert de preuve, ou l’entraînement lui-même si la séance est partie à la corbeille. Le niveau n’est pas proposé (6.6). Le bilan se termine par la prochaine étape de la compétence (6.7), puis « Retour à l’espace » et « Voir la séance ». Les exercices et leurs résultats restent repliés en bas.
- **L’écran** prend toute la page, hors de la mise en page de l’app (spec 7) : une barre de progression, le caractère en grand, la réponse au clavier, « Vérifier » puis « Continuer » (Entrée suffit), le retour juste en vert, le reste en ambre (pas de rouge), sans vies ni séries.
- **Sauvegardes** : l’export et l’import gardent les exercices (`training_items`, après les fichiers, car une réponse en photo en sera un au lot 3).


## 2026-12-22 — Transcription des vidéos YouTube (lot ajouté avant l’étape 5, lot 2)

- **Gemini regarde la vidéo depuis son lien** (`fileData.fileUri`), en basse résolution (`MEDIA_RESOLUTION_LOW`) : seuls les mots comptent. L’essai sur « Me at the zoo » : environ 85 jetons par seconde, soit à peu près 50 000 jetons pour dix minutes. Seules les vidéos publiques et finies se transcrivent : l’API YouTube Data (`videos`, 1 unité pour 50 vidéos) dit d’abord le titre, la durée, si la vidéo est publique et si c’est un direct en cours.
- **Par passages de dix minutes** (`videoMetadata` : début et fin) ; un reste d’une minute ou moins rejoint le passage d’avant. Les temps d’un passage sont comptés depuis le début de la vidéo (vérifié par l’essai) ; si l’IA les compte depuis le début du passage (tous avant lui), le Worker les décale. Ils sont bornés au passage.
- **Dans la file des MP4**, le navigateur envoie les passages un à un au Worker et enregistre chaque réponse : l’onglet doit rester ouvert, ce qui est fait reste, « Reprendre » repart du dernier passage sans fichier à choisir. Le Worker ne garde rien. Trop d’appels dans la minute : le passage est renvoyé une fois une minute plus tard. Quota du jour : les vidéos en attente échouent aussitôt avec le même message, sans appel, jusqu’à « Réessayer ».
- **Une vidéo par fiche au plus** (`transcripts.source_ref`, unique par fiche) : transcrire de nouveau une vidéo reprend sa transcription, ou la laisse si elle est finie.
- **Le bouton est sur toute fiche qui contient un lien YouTube**, dans un champ ou dans le texte, pas seulement les « Leçon vidéo ». À l’import d’une playlist, aucune case n’est cochée au départ : chaque passage coûte du quota.
- **« Construire un parcours » sur une playlist lit la transcription de chaque leçon** : ses moments (quelques minutes chacun) suivent la leçon, et une chose à savoir peut renvoyer au moment qui l’enseigne. Les transcriptions sont lues en deux ou trois appels groupés (le plan gratuit de Cloudflare limite un appel du Worker à 50 sous-requêtes) ; au-delà de ce que l’IA lit en cinq parties, chaque leçon garde la même part, ses premiers moments.

## 2026-12-22 — Étape 5, lot 2 : entraînements écrits par l’IA, formats de l’espace, défis pratiques

- **Trois formats écrits par l’IA dans ce lot** : QCM, flashcards et défis pratiques. Ce sont ceux que l’app corrige sans IA (le QCM) ou que la personne évalue elle-même (flashcards, défis). Traduction, question ouverte, code, explication inverse et écriture manuscrite demandent une correction par l’IA : ils arrivent au lot 3. On peut déjà les cocher dans les formats d’un espace, marqués « Bientôt ».
- **Les formats d’un espace** sont une colonne de `spaces` (`training_formats`, dans l’ordre où on les coche), réglée dans « Réglages de l’espace ». « S’entraîner » les propose en premier, le premier choisi d’office. La création guidée en propose, chacun une ligne qu’on garde ou qu’on décoche ; une proposition sans formats reste valable (champ facultatif), pour ne pas casser une réponse plus ancienne.
- **Un seul appel** écrit tout l’entraînement. L’IA reçoit les choses à savoir de la compétence (nommées i1, i2…), et des passages de la base (s1, s2…) : les notes des leçons liées, les moments de leurs transcriptions, les pages des fichiers, les extraits des fiches liées, dans un budget d’environ 24 000 caractères. Elle reçoit aussi les derniers exercices déjà faits, pour ne pas les répéter. Elle répond par références ; le Worker les remplace par les vraies fiches et rejette ce qui ne renvoie à rien.
- **Mode `base` ou `base_general`** : `base` quand la base a des passages, et alors un exercice marqué « connaissance générale », ou sans citation ni chose à savoir visée, est retiré. Sans passage, ou pour un défi pratique (on s’entraîne au geste, pas à un texte), le mode est `base_general` et l’écran le signale (« Connaissance générale »).
- **QCM** : les choix sont mélangés par le Worker, la bonne réponse est son rang ; la correction est immédiate, avec l’explication et les fiches citées, chacune un lien (au fichier et à la page quand il y en a).
- **Flashcards auto-évaluées** : recto, « Voir la réponse », puis « Je savais », « Presque » ou « Pas encore » (juste, à moitié, faux). Pas de saisie : l’intérêt d’une carte est de se tester vite.
- **Défis pratiques** : ce qui compte comme réussi (gardé aussi comme critère, `rubric`) et un conseil ; puis une note, un lien et une capture d’écran, tous facultatifs, et « Réussi », « Presque » ou « Pas encore ». La capture est un fichier de la fiche de l’entraînement (`answer_file_id`), comme le seront les photos du lot 3.
- **La difficulté** part du niveau de la compétence (Pas commencé et Découverte : facile ; En cours : moyen ; À l’aise et Maîtrisé : difficile) et se change avant de commencer. Elle est gardée avec l’entraînement.
- **« S’entraîner »** est dans le panneau de toute compétence, dans le menu « Plus » d’une fiche d’un type à soi ou d’une source, et dans la prochaine étape, sur la chose à savoir proposée (l’IA la vise d’abord). La lecture des kana reste sans IA, proposée quand les choses à savoir en contiennent.
- **Le bilan** propose aussi une preuve pour la compétence d’une chose à savoir travaillée, quand l’entraînement partait d’une fiche.
- **Claude (connecteur MCP)** voit les entraînements avec `list_trainings` : format, état, score, mode de connaissance, ce qu’ils visent et la séance qui les raconte.
- **Une évaluation de la CI** joue deux cas sur le vrai Gemini : un QCM en mode `base` sur la transcription d’une leçon de particules, un défi de guitare (Em7 → G) en `base_general`.

## 2026-12-22 — Étape 5, lot 3 : correction par l’IA, réponses ouvertes et photos

- **Cinq formats corrigés par l’IA** : question ouverte, traduction, code, explication inverse et écriture à la main. L’IA les écrit comme les autres, en un appel, avec une réponse modèle et ce qui compte pour juger (`rubric` : les points attendus, les variantes acceptées). Tous les formats de la spec sont maintenant proposés ; l’étiquette « Bientôt » des réglages de l’espace disparaît. Comme la liste devient longue, « S’entraîner » montre d’abord les formats de l’espace, les autres derrière « Plus de formats ».
- **Une traduction demande de traduire** (retour de l’utilisateur, 2026-12-22) : l’IA avait écrit « Quel est le nom du tableau des hiragana… ? » sous « Traduis ». La consigne impose « Traduis : » suivi de la phrase ou du mot, jamais une question de cours, et, quand la base ne contient que des kana, de faire traduire des mots courts écrits avec ces kana. Le Worker retire tout exercice de traduction qui ne commence pas par « Traduis » ou « Traduire ».
- **Correction par lot à la fin**, en un seul appel (spec 8.10, économie de quota) : une réponse ouverte est gardée sans résultat (« Réponse gardée : l’IA la corrigera à la fin ») et l’entraînement passe au suivant. La correction au fur et à mesure, que la spec laisse en option, n’est pas faite : elle coûterait un appel par exercice.
- **Sur papier** : pour une réponse ouverte, « Sur papier » à côté de « Valider » ; l’écriture à la main ne se fait que sur papier (« C’est écrit »). L’écran demande de noter le numéro de l’exercice à côté de la réponse. À la fin, une ou plusieurs photos de la feuille (jusqu’à 5, réduites dans le navigateur à 2000 px en JPEG) suffisent pour toutes les réponses sur papier : écrire dix phrases puis prendre dix photos serait pénible. Les photos sont des fichiers de la fiche de l’entraînement, comme la capture d’un défi.
- **Ce que l’IA rend** pour chaque exercice : juste, presque ou faux, un retour d’une ou deux phrases qui nomme la notion à revoir, et pour une réponse sur papier ce qu’elle a lu (gardé avec la réponse, pour que la personne voie si la lecture des kana est fiable) et la photo où elle l’a lu (`answer_file_id`). Une réponse introuvable ou illisible sur les photos compte comme passée, avec la raison.
- **La notion citée** est celle de l’exercice : ses citations (leçon, moment, page) s’affichent sous le retour, chacune un lien. Le Correcteur ne relit pas les passages de la base : la réponse modèle, `rubric` et l’explication suffisent, et l’appel reste léger avec des photos.
- **Sans appel quand c’est inutile** : une réponse tapée identique à l’attendue (casse, espaces et ponctuation mis à part) est juste d’office ; une réponse sur papier sans photo compte comme passée ; s’il ne reste rien à demander, aucun appel n’a lieu.
- **Le Worker corrige, l’app garde** : `/training/correct` lit l’entraînement et les photos avec le jeton de la personne, puis rend les corrections ; l’app les garde en une fois (`correct_training`, qui ne touche que les exercices encore sans résultat). Comme pour la génération, rien n’est écrit par le Worker.
- **Quand l’IA ne peut pas** (quota du jour, surcharge) : les réponses restent gardées, on peut réessayer plus tard, ou « Corriger moi-même » : la réponse attendue à côté de la sienne, puis « Juste », « Presque » ou « Faux ».
- **Avant le bilan**, l’écran « La correction » montre chaque réponse ouverte avec son résultat, ce que l’IA a lu, son retour, la réponse attendue et la notion. Le bilan, plié en bas, garde aussi le retour et la lecture.
- **Les messages d’erreur du Worker** (quota, IA surchargée) s’affichent tels quels sur les écrans d’entraînement ; avant, la fenêtre « S’entraîner » disait « Une erreur inattendue ».
- **Évaluations de la CI** : des phrases à traduire en mode `base` sur la leçon des particules, et la correction de deux traductions tapées et d’une feuille de kana en photo. Faute de photo manuscrite dans le dépôt, la feuille est écrite dans une police japonaise : la lecture de vrais kana manuscrits reste à essayer par l’utilisateur (spec 16, question 3).

## 2026-12-22 — Importer une seule vidéo YouTube

- **Demandé par l’utilisateur** : le plan parlait d’« une vidéo seule ou une playlist », mais seul l’import d’une playlist existait ; pour une vidéo, il fallait coller son lien dans une fiche. « Importer une vidéo YouTube » rejoint « Importer une playlist YouTube » dans le menu « Plus » d’un espace.
- **Même fiche qu’une leçon de playlist** : une « Leçon vidéo » (le type et la galerie « Leçons vidéo » sont créés la première fois, comme pour une playlist), sans Source ni ordre. Elle n’entre donc pas dans « la leçon suivante » de la prochaine étape, qui suit une playlist.
- **Une vidéo, une fiche** : importer de nouveau la même vidéo, ou l’importer dans un autre espace, reprend la leçon déjà là (ajoutée à cet espace) ; une playlist qui la contient la reprend aussi.
- **La description** est lue avec le titre et la durée dans le même appel à l’API YouTube (une unité de quota) et devient les notes de la leçon.
- **« Transcrire la vidéo » est cochée d’office** pour une vidéo seule : on l’importe en général pour s’en servir. Elle ne l’est pas pour une playlist, où chaque vidéo coûte du quota. Une vidéo non publique s’importe sans transcription possible, et l’écran dit pourquoi.

## 2026-12-23 — Étape 5, lot 4 : entraînements tirés d’un document d’exercices

- **Où** : dans la fenêtre « S’entraîner » d’une fiche (menu « Plus »), quand elle a un fichier dont la lecture est finie (PDF, PowerPoint, texte). Un choix « Les exercices » apparaît : « Écrits par l’IA » (par défaut, comme avant) ou « Tirés de <fichier> », un par fichier. Pas de nouveau bouton : c’est le même geste, sur la fiche qui porte le PDF.
- **Ce qui disparaît alors** : le format et la difficulté. La forme de chaque exercice est celle du document, choisie par l’IA exercice par exercice (QCM quand le document donne des choix, traduction, écriture à la main, code, explication, sinon question ouverte) ; le format gardé avec l’entraînement est le plus fréquent. Restent les pages (facultatives : sans elles, les 40 premières), le nombre d’exercices au plus et la demande libre.
- **Recopier, pas inventer** : l’IA garde les mots du document, un exercice par question (« Exercice 2 a », « 2 b »…), la consigne commune répétée dans chacun, avec son numéro affiché au-dessus et sa page citée. Elle laisse de côté ce qui ne se fait pas dans l’app (une écoute, une image absente du texte, un travail à deux).
- **Le corrigé** : quand le document en a un, la réponse en vient. Il est souvent à la fin : quand des pages sont choisies, le Worker lit aussi, à part, les pages du document qui ressemblent à un corrigé (« Corrigé », « Solutions », « Réponses », « 解答 »…), jusqu’à 8. Sans corrigé, l’IA écrit la réponse, et l’écran de correction dit « Réponse proposée par l’IA » au lieu de « Réponse attendue ». Le Correcteur le sait aussi : une réponse modèle de l’IA peut être fausse, il juge alors d’après la consigne.
- **Une lettre suffit** : un corrigé qui dit « b) » désigne le deuxième choix ; les choix d’un QCM tiré d’un document gardent leur ordre (ceux écrits par l’IA restent mélangés).
- **Refaire une fiche** : les exercices déjà faits sur cette fiche passent après les autres (ratés avant réussis), pour avancer dans un long document d’une fois sur l’autre.
- **Aucun exercice dans les pages** : message « Je n’ai trouvé aucun exercice dans ces pages du fichier. Essaie d’autres pages. », sans entraînement créé.
- **Même chemin ensuite** : l’entraînement est un entraînement de l’IA comme les autres (mode `base`), corrigé comme au lot 3, photos comprises.
- **Le sens d’une traduction** (vu dans l’évaluation de la CI) : Gemini avait fait traduire « わたしは がくせいです » vers le français, et « は » seul. La consigne dit maintenant : la phrase à traduire est en français, la réponse dans la langue apprise, sauf si la demande libre dit l’inverse ; jamais une particule ou un caractère seul. Flash Lite n’en tient pas compte à chaque fois : le Worker retourne alors l’exercice (la réponse en français devient la phrase à traduire, la phrase en japonais la réponse attendue), quand la phrase est dans une autre écriture que l’alphabet latin et la réponse non. Une demande libre laisse l’exercice tel quel ; les exercices tirés d’un document aussi.

## 2026-12-23 — Étape 6, lot 1 : vues en colonnes et tier lists

- **Découpage de l’étape 6** en 5 lots (`plan.md`) : colonnes et tier lists ; morceaux de guitare ; frise, calendrier et grille des kana ; tableaux de bord ; complétion web des jeux. L’import de playlist YouTube, que la spec range dans l’étape 6, est fait depuis l’étape 4.
- **Glisser-déposer natif du navigateur** (HTML5), sans bibliothèque : il suffit à la souris sur PC, n’alourdit pas l’app et se teste. Il ne marche pas au doigt sur téléphone : l’optimisation pour téléphone est « plus tard » (spec 15), et le menu « Déplacer » de chaque carte fait tout ce que fait la souris, au clavier comme au doigt.
- **Vue en colonnes** : une colonne par option d’un champ « Statut » ou « Choix » du type de la vue (le champ `group_by` de ses réglages), dans l’ordre des options, plus « Non renseigné » s’il reste des fiches sans valeur. Glisser une carte change ce champ de la fiche (une nouvelle version, comme toute modification). L’ordre dans une colonne suit le tri de la vue : il n’est pas gardé carte par carte. Une vue en colonnes montre un seul type : sans champ de choix, elle ne se crée pas.
- **Tier lists** : chacune est une vue (`layout = 'tierlist'`), avec ses filtres : « Switch 2 » est une tier list filtrée sur la plateforme. Ses paliers (id stable, nom, couleur) sont dans les réglages de la vue ; la place de chaque fiche (palier, rang) dans la table `tierlist_placements`, comme le prévoit la spec (10.1). Le rang est un nombre à virgule : une carte posée entre deux autres prend le milieu, et le palier est renuméroté quand deux rangs se touchent. Une fiche sans place attend dans « À classer », dans l’ordre de la vue. Retirer un palier renvoie ses fiches dans « À classer » ; le renommer les garde.
- **Couleurs des paliers** : celles des espaces, plus un ambre ; pas de rouge (P2), le S est rose.
- **La création guidée ne propose pas encore ces vues** : ses dispositions restent tableau et galerie (`SETUP_VIEW_LAYOUTS`), pour ne pas changer ses évaluations dans ce lot. Elle pourra proposer des colonnes par statut plus tard.
- **Note /20 en étoiles** (spec 10.3) : 20 = 5 étoiles, une étoile pour 4 points, arrondi à la demi-étoile. Affichée dans les vues et à côté de la saisie de la fiche ; la saisie reste un nombre (15,5 est permis). Les lecteurs d’écran entendent « 15,5 sur 20 ».

## 2026-12-23 — Étape 6, lot 2 : morceaux de guitare

- **Accords et grattage gardés en texte** : un champ « Accords » garde « Em7 G Dsus4 A7sus4 Cadd9 », un champ « Motif de grattage » garde « ↓ ↓↑ ↑↓↑ ». Ils restent lisibles partout où le texte l’est (recherche, export, Gemini Notebook, l’IA), sans format à part. Les diagrammes sont dessinés à l’affichage. Le grattage s’écrit avec des boutons ou des lettres (D, U, x, .), convertis en flèches ; un motif illisible n’est pas enregistré.
- **Diagrammes dessinés par l’app**, en SVG, sans `svguitar` : quelques lignes et cercles suffisent. Les positions viennent de `@tombatossals/chords-db` (licence MIT, citée dans le fichier) : seule la première position de chaque accord est gardée, dans `apps/web/src/music/chord-shapes.json` (16 Ko au lieu de 900). Les noms s’écrivent librement (F#m, Gb, CM7, D/F#) ; une basse inconnue de la base donne l’accord sans elle ; un nom inconnu montre un « ? ». La position affichée est celle de la base : pour Wonderwall, Em7 et G diffèrent un peu de la version du morceau (022033, 320033).
- **La grille de morceau est un seul bloc** du contenu (`songGrid`, ses sections en attributs), modifié dans une fenêtre « Modifier la grille » plutôt que dans le texte : nom, accords, répétitions et paroles par section, dans l’ordre. Dans la fiche, elle montre les diagrammes de tous ses accords, puis chaque section avec ses paroles à côté ; sur écran étroit, les paroles passent dessous, repliées (spec 10.4).
- **La tablature** est un bloc de texte à chasse fixe (`tablature`), qui part d’un modèle de six cordes. Entrée fait une nouvelle ligne ; trois Entrée à la fin, ou Ctrl+Entrée, en sortent.
- **L’IA peut proposer et remplir ces champs** (création guidée, Bibliothécaire, Étoffer) : seuls des noms d’accords et un motif lisible sont gardés. Elle ne réécrit pas une fiche qui contient une grille ou une tablature (« Réécrire proprement » les perdrait).

## 2026-12-23 — Étape 6 revue : des blocs généraux plutôt que des blocs de guitare

- **Pourquoi** : après le lot 2, l'utilisateur trouve qu'il y a trop d'actions, trop d'affichage, et que tout est propre à la guitare : pour apprendre la batterie, rien ne marcherait. Et ce n'est pas qu'une question d'instruments : la même chose vaut pour tous les domaines (cuisine, sport, école…).
- **La règle** : pas de fonction codée pour un seul domaine. L'app a quelques blocs généraux (tableau, sections, étapes, grille, notation), que l'IA choisit et règle pour le domaine de l'espace (spec 10.4, annexe A8). L'utilisateur ne construit ni type ni bloc à la main : la création guidée propose aussi le modèle de fiche de chaque type.
- **Modèle de fiche** (`entry_types.template`) : un document de départ, copié dans chaque nouvelle fiche du type. Il ne contredit pas P4 (« aucun modèle préinstallé ») : il est proposé par l'IA pour l'espace de l'utilisateur, et validé par lui.
- **Pas de minuteur** dans le bloc Étapes : un compte à rebours mettrait une pression que P2 refuse. La durée s'affiche, avec le total.
- **Les champs `chords` et `strum`** ne sont plus proposés (ni dans l'éditeur de types, ni par l'IA) ; leurs valeurs restent et s'affichent en texte. La grille de morceau devient un bloc Sections ; la tablature, un bloc Notation à chasse fixe ; les diagrammes d'accords, un format du bloc Notation (le code des diagrammes du lot 2 sert là).
- **Ordre** : modèles de fiche avec tableau, sections et étapes, et la création guidée (lot 3) ; grille avec un son (lot 4) ; notations (lot 5). Frise, calendrier, kana, tableaux de bord et complétion web suivent.

## 2026-12-23 — Étape 6, lot 3 : modèles de fiche et blocs généraux

- **Un seul nœud pour les blocs généraux** (`configBlock`) : son genre (`table`, `sections`, `steps`), ses réglages (`config`) et ce qui est rempli (`data`). Le code partagé (`blocks.ts`) les lit avec indulgence : une partie abîmée reprend sa valeur par défaut, un genre inconnu n’est rien. Un nouveau genre (grille, notation) s’ajoute là, sans nouveau nœud.
- **Modifier dans une fenêtre** : chaque bloc montre ce qu’il contient et un seul bouton, « Modifier ». La fenêtre montre d’abord ce qu’on remplit ; les réglages (titre, colonnes, noms de la ligne et du texte, répétitions, durées) sont repliés en bas (« Réglages du bloc »). Seules les étapes se cochent depuis la fiche, sans ouvrir le bloc. Un tableau ou une liste vide s’ouvre avec une ligne à remplir ; les lignes vides ne sont pas gardées.
- **Le modèle est copié par la base** (`create_entry`) : toute fiche créée, à la main ou par l’IA, part du modèle de son type. Une fiche que le Bibliothécaire crée depuis une capture garde le texte capté, puis les blocs du modèle. Le texte cherchable d’une fiche neuve reste vide : ses blocs sont vides. La création guidée enregistre le modèle avec chaque nouveau type (`create_space_with_types`). Les sauvegardes le gardent, comme toute colonne ; une sauvegarde plus ancienne n’en a pas.
- **Le modèle se modifie avec l’éditeur des fiches**, dans une carte « Modèle de fiche » de l’éditeur de types (pas pour les types du système, qui ont leurs écrans). Il est gardé en enregistrant le type, comme les champs. Modifier le modèle ne touche pas les fiches déjà créées.
- **« Proposer des blocs »** (route `/types/blocks`) : pour un type déjà fait, l’IA lit son nom, ses espaces et ses champs, avec les mêmes règles que la création guidée ; les blocs vérifiés s’ajoutent à la fin du modèle, et ne sont gardés qu’en enregistrant. Sans bloc utile, l’app le dit.
- **Consigne de la création guidée** : un paragraphe « Le modèle de fiche » (genres, quand en mettre, exemples de domaines variés : morceau, recette, séance de sport, leçon, cours, logiciel). Pour l’arbre A2, instable en CI (Gemini laissait « Hiragana » et « Katakana » sans parent), la consigne demande maintenant de proposer la compétence qui regroupe et de la mettre dans leur `part_of`.
- **Ce qui disparaît du lot 2** : les boutons « Grille de morceau » et « Tablature », les diagrammes sous le champ « Accords » et les boutons du grattage. Une grille de morceau s’ouvre en bloc Sections (ligne « Accords », texte « Paroles ») et est enregistrée ainsi à la prochaine modification. La tablature devient « Texte à chasse fixe », qui part vide. Les champs « Accords » et « Motif de grattage » existants restent, en simple texte. Le dessin des diagrammes est gardé pour le bloc Notation (lot 5).
- **« Réécrire proprement »** ne s’applique pas à une fiche qui contient un bloc (comme pour un tableau ou du code) : la réécriture le perdrait.
- **Un type d’un autre domaine n’est pas réutilisé** (vu dans l’évaluation de la CI : un espace Batterie reprenait le « Morceau » de l’espace Guitare, sans modèle de batterie). L’IA lit maintenant le modèle de fiche des types existants, et la consigne dit qu’un type d’un autre domaine ne convient pas, même s’il porte le même nom (« Morceau de batterie »). Si elle propose quand même un type du même nom avec son propre modèle, il devient un nouveau type nommé d’après l’espace : « Morceau (Batterie) ». Sans modèle à lui, le type existant est réutilisé, comme avant.

## Étape 6, lot 3 revu : champs et blocs dans une seule liste

- **La critique** : « Pourquoi la partie Bloc est-elle différente des attributs d'une fiche ? » L'éditeur de types avait deux cartes (« Champs », « Modèle de fiche »), la revue de la création guidée deux listes, et seul le modèle avait un bouton IA.
- **Ce qui reste distinct, dans les données** : un champ est une valeur par fiche (`properties`), qui sert aux vues (tri, filtre, regroupement, tier list) et que l'IA remplit ; un bloc est une liste dans le contenu (le modèle de fiche), de longueur variable, placée entre les notes. Fusionner pour de bon (un bloc comme genre de champ) ôterait au bloc sa place dans le texte sans rien apporter aux vues : écarté.
- **Ce qui change, à l'écran** : une seule carte « Ce que contient une fiche » dans l'éditeur de types, les champs puis les blocs, dans l'ordre de la fiche. « Ajouter à la fiche » propose les genres de champ puis « Tableau (lignes et colonnes) », « Sections (parties nommées) », « Étapes (à cocher) » ; un bloc ajouté part vide. Chaque bloc se renomme dans la liste ; « Régler » ouvre sa fenêtre avec ses réglages dépliés. Les types du système n'ont ni blocs ni bouton IA.
- **Le modèle n'a plus son propre éditeur de texte** : il est fait de blocs. Un texte écrit dans un modèle avant ce changement est gardé, après les blocs.
- **Un seul bouton « Proposer avec l'IA »** (route `/types/contents`, remplace `/types/blocks`) : l'IA lit le type, ses espaces, ses champs et ses blocs, et propose ce qui manque, champs et blocs, avec les règles de la création guidée. Un champ ou un bloc du même nom que l'existant est écarté ; une clé déjà prise est refaite. Rien n'est gardé avant « Enregistrer ».
- **Création guidée** : une liste par type (« Ce que contient une fiche »), la ligne résumée « Contient : Note, Ingrédients, Préparation ».
- **Liste des types** : « 3 éléments » (champs et blocs) au lieu de « 3 champs ».

## Étape 6, lot 4 : bloc Grille, avec un son

- **Forme** : `config` = titre, lignes (`id`, nom, son ou aucun), nombre de cases (1 à 64), cases par temps (1 à 16), compte (`beats` ou `days`) ; `data` = tempo (30 à 300 bpm, 90 par défaut) et cases cochées par ligne (leurs index). Le tempo est dans `data` : il change d'un morceau à l'autre, comme ce qu'on remplit ; il se règle dans la fenêtre « Modifier ».
- **Sons génériques, pas d'instrument** : quatre sons synthétisés en Web Audio (grave, claqué, aigu, note), sans fichier à charger ni dépendance. L'IA les choisit pour le domaine (grosse caisse → grave, caisse claire → claqué, charleston → aigu). Pas de son par défaut pour une grille de jours.
- **Écoute** : un ordonnanceur à courte avance (25 ms, 120 ms d'avance) pour garder le temps malgré les minuteurs du navigateur ; la case jouée est entourée ; une case cochée pendant l'écoute s'entend au tour suivant. Le contexte audio n'est créé qu'au premier clic sur « Écouter » (règle des navigateurs, et rien ne se joue tout seul).
- **Cocher dans la fiche** : comme les étapes, les cases se cochent sans ouvrir la fenêtre (une action directe, P11) ; la fenêtre sert au tempo et aux réglages.
- **Texte** : une ligne par ligne remplie, « x-x- x-x- » par temps, ou les jours ; en Markdown, un bloc de code aligné (et le tempo si la grille s'écoute).


## Retirer la photo d'une réponse d'un entraînement terminé

- **Le problème** : un entraînement terminé ne change plus (étape 5, lot 1). Or retirer un fichier gardé comme photo d'une de ses réponses met `answer_file_id` à vide par la clé étrangère, et cette mise à jour était refusée. Le fichier ne pouvait donc pas être retiré, et le script qui efface les données de test échouait (« This training is finished »).
- **La correction** (migration `20270112000000_training_file_removed`) : retirer seulement la photo est permis ; le reste d'un entraînement terminé ne change toujours pas.

## Un bloc proposé d'un genre inconnu est ignoré, pas la proposition

- **Vu en test** : la page ouverte avant le déploiement du bloc Grille (l'app attend qu'on clique « Mettre à jour ») ne connaissait pas `grid` ; le Worker, déjà à jour, en proposait un pour la batterie, et toute la proposition était refusée (« L'IA n'a pas pu t'aider cette fois »).
- **Désormais** : les blocs d'une proposition (création guidée, « Proposer avec l'IA ») sont lus un par un ; un genre que cette version ne connaît pas est laissé de côté. Le bloc Notation (lot 5) n'empêchera donc pas une page restée sur l'ancienne version de recevoir le reste.

## Étape 6, lot 5 : bloc Notation

- **Forme** : `config` = titre, format (`score`, `formula`, `diagram`, `chords`, `monospace`), instrument des accords (`guitar`, `ukulele`, `keyboard`) ; `data` = un texte (20 000 caractères au plus). Un format inconnu est lu en texte à chasse fixe, un instrument inconnu en guitare.
- **Bibliothèques** : abcjs (partition, notation ABC), KaTeX (formules), Mermaid (schémas). Ce sont les références de leur format, écrites par l'IA sans aide. Chacune se charge au premier bloc de son format (environ 3 Mo à elles trois, Mermaid surtout) ; un petit greffon du build les repère et les retire de ce que l'app installée télécharge d'avance (`vite.config.ts`).
- **Erreurs** : une formule ou un schéma qui ne se lit pas s'affiche tel quel, sous un message ambre (pas de rouge). KaTeX tourne en mode sûr (pas de commande qui exécute du code), Mermaid en `securityLevel: 'strict'`.
- **Accords** : guitare, la table de positions existante ; ukulélé, une recherche sur les quatre cordes (sol do mi la), cases 0 à 7, écart de trois cases au plus, la position la plus basse et la plus serrée d'abord ; clavier, l'accord en position fondamentale sur deux octaves, la basse en dessous pour un accord renversé (« C/E »). Dessinés en SVG, sans bibliothèque.
- **Tablature** : le bloc « Texte à chasse fixe » de l'étape 6, lot 3, disparaît du menu : c'est le format `monospace` du bloc Notation. Une tablature déjà saisie s'ouvre en Notation à chasse fixe, et l'export lit encore l'ancienne forme d'une fiche pas encore rouverte.

## Étape 6, lot 6 : frise, calendrier, grille des choses à savoir

- **La date d'une frise ou d'un calendrier** est un nouveau réglage de la vue, `date_by` : un champ « Date » du type, ou `$created` / `$updated` (la date de création par défaut). La base acceptait déjà les dispositions `timeline` et `calendar`, sans migration.
- **Ordre de la frise** : une frise suit toujours sa date ; « Ordre » (les plus anciennes ou les plus récentes d'abord) s'enregistre comme le tri de la vue sur ce champ. Le tri, le regroupement et la couverture ne s'y règlent pas ; le calendrier n'a pas non plus « Champs affichés » (seuls les titres y tiennent).
- **Calendrier sur téléphone** : sept colonnes de 50 px ne laissent pas lire un titre ; les jours n'y montrent que leur nombre de fiches, et un jour touché liste les siennes sous le mois. Sur un écran plus large, trois titres par jour, puis « + N ».
- **Fiches sans date** : elles ne sont pas placées, mais comptées sous la vue (« 2 fiches sans date n'apparaissent pas ici »), pour qu'aucune ne disparaisse sans qu'on le sache.
- **La création guidée** peut proposer une frise ou un calendrier (`date_field` : le champ date, ou « Créée ») ; un champ qui n'est pas une date est remplacé par le premier champ date du type, sinon par la date de création.
- **Grille des kana, rendue générique** : pas d'écran propre aux kana. Dès 4 choses à savoir, une compétence peut les montrer en grille ; une case se coche d'un clic. La grille s'ouvre d'elle-même quand toutes font 10 caractères au plus (des kana, des accords, des notes), la liste sinon. Une chose plus longue prend une case de 2 ou 3 colonnes, sur deux lignes au plus (le texte entier en info-bulle). « Liste » ramène la liste habituelle, avec son menu (renommer, déplacer, retirer) et les preuves. Le choix Grille/Liste est gardé par compétence dans le navigateur, comme celui de la carte des compétences. D'abord, la grille n'était offerte que si toutes étaient courtes : une seule chose longue la faisait disparaître sans explication (retour de test).


## Étape 6, lot 7 : tableaux de bord à widgets

- **Cinq sortes de widgets, les mêmes partout** (question ouverte 6, réglée avec l'utilisateur le 2026-12-24) : Chiffre, Au fil des mois, Compétences, Dernières fiches, Objectifs. Ni widget d'entraînement ni de consommation de l'IA : ils ont déjà leur place. Les dernières séances ne sont pas dans le tableau global : le Journal les montre juste dessous.
- **Stockage** : une table `dashboards` (`space_id` null pour le tableau global, un seul par espace et un seul global : `unique nulls not distinct`), ses widgets en une liste JSON lue avec indulgence (un réglage abîmé reprend sa valeur par défaut, un widget d'une sorte inconnue est ignoré). Chaque widget garde tous les réglages, quelle que soit sa sorte, pour que changer de sorte garde les autres. Les chiffres sont calculés par l'app à partir de ce qu'elle charge déjà (séances, fiches de l'espace, compétences, objectifs) ; rien d'autre n'est stocké.
- **Tableau de départ, sans ligne en base** : tant qu'un tableau n'est pas modifié, l'app montre le sien (le global suit la liste des espaces non archivés). La ligne s'écrit à la première modification.
- **Un espace dans le tableau global** : tant que le global n'est pas modifié, chaque espace y est représenté par le premier widget de son propre tableau qui n'est ni Compétences ni Objectifs (le global les montre déjà pour tous les espaces), sinon par son temps de séance du mois. D'abord c'était toujours le temps de séance : 0 pour un espace où l'on ne fait pas de séances, comme une collection de jeux (retour de l'utilisateur). Une fois le global modifié, sa liste ne bouge plus : un nouvel espace s'y ajoute par « Ajouter un widget ».
- **Fiches d'un type dans le tableau global** : elles se comptent dans un espace choisi (« De quoi » n'offre les types qu'une fois l'espace choisi), pour ne charger que les fiches de cet espace. Les séances, les compétences et les objectifs peuvent porter sur tous les espaces.
- **Un widget qui ne trouve plus son type ou sa vue** le dit (« règle-le, ou retire-le ») au lieu de disparaître.
- **Au fil des mois** : des barres d'une seule couleur, la valeur du mois en cours écrite au-dessus, les autres au survol, et un tableau pour les lecteurs d'écran. La grille passe de 2 à 4 colonnes selon la largeur du tableau lui-même (requête de conteneur), pas celle de la fenêtre.
- **La création guidée** propose 2 à 4 widgets (`widgets` : sorte, « séances » ou un type, « nombre », « durée » ou un champ, période) ; le Worker garde ceux qui portent sur les séances ou sur un type de l'espace, un seul de chaque, et la revue les affiche « Au tableau de bord : … », à garder ou non. Ils suivent les types et les champs renommés ; un widget sur un type laissé de côté n'est pas créé, un total sur un champ laissé de côté compte les fiches. Ils sont créés avec l'espace, dans la même transaction (`p_space -> 'dashboard'`).
- **Sauvegarde** : la table `dashboards` est dans l'export et l'import (après les vues).


## Étape 6, lot 8 : complétion web, par Claude

- **Claude plutôt que Gemini** (réglé avec l'utilisateur le 2026-12-24) : l'ancrage Google Search n'est pas offert sur les modèles Gemini 3 en accès gratuit (tableau des prix de l'API Gemini, vérifié le 2026-12-24) ; l'activer demande la facturation de la clé, et tous les appels IA de l'app deviendraient payants. Claude, avec l'abonnement Pro de l'utilisateur, cherche sur le web et passe par le connecteur DamdiPedia (étape 4, lot 2), sans coût de plus.
- **Dans l'app** : « Compléter depuis le web » dans le menu « Plus » d'une fiche dont le type a un champ « Se trouve sur le web » ouvre claude.ai avec la demande écrite (les champs vides, ou tous s'ils sont remplis, pour les mettre à jour). Rien d'autre à l'écran.
- **Dans le connecteur** : list_spaces marque ces champs `web: true` ; create_entry et update_entry de propose_changes acceptent `sources` (une adresse https par clé de champ, refusée sinon, ou pour un champ sans valeur) ; le résumé montre « (source : site) » ; get_entry rend les sources. Les valeurs passent par la validation habituelle (proposées, puis appliquées avec l'accord de l'utilisateur).
- **Stockage** : `fields._sources`, par clé de champ, `{ url, date }` (le jour où la page a été lue : un prix change). Appliquer une proposition fusionne les sources clé par clé (avant, `fields || payload.fields` les aurait toutes remplacées), et une valeur changée sans source perd l'ancienne (migration `20270114000000_field_sources.sql`). Dans l'app, une valeur changée à la main ou par une carte déplacée dans une vue en colonnes perd aussi la sienne.
- **Générique** : la case vaut pour tout type et tout domaine (calories d'un aliment, année de sortie d'un film) ; la création guidée la coche pour une information publique (`web` du champ écrit), jamais pour ce que la personne note elle-même ; une évaluation de la CI le vérifie sur le type Jeu.
- **Propositions de Claude hors séance** (corrigé le 2026-12-24, au premier essai de l'utilisateur) : une proposition devait appartenir à une capture ou à une fiche (contrainte `ai_proposals_one_group`, étape 2), et celles que Claude fait sans séance n'avaient ni l'une ni l'autre : la base les refusait (« Internal error » dans Claude), depuis le lot du connecteur. Une proposition appartient maintenant à un groupe au plus ; une de Claude peut n'en avoir aucun (migration `20270115000000_mcp_proposals_alone.sql`, avec un test SQL et un test d'intégration du Worker qui reprend l'appel de Claude).

## Étape 7, lot 1 : actions IA perso sur une fiche

- **La Mémoire fait le travail** : une action est une question à la Mémoire (étape 4, lot 1) centrée sur une fiche (`entry_id` de la demande) : la fiche est lue d'abord et donnée comme e1 avec la consigne, puis la boucle d'outils habituelle lit le reste de la base si la consigne le demande. Pas de second moteur : citations, étapes affichées, « Élargir » et quota sont ceux de la Mémoire. La réponse peut aller jusqu'à une page (4 096 jetons au lieu de la réponse courte de la Mémoire), et l'usage est compté sous « action ».
- **Connaissance** : « ta base seulement » ou « ta base et sa connaissance générale » (8.3). Le web n'est pas proposé ici : il passe par Claude (étape 6, lot 8), Gemini ne cherchant pas gratuitement sur le web.
- **Actions fournies** : montrées tant qu'elles ne sont pas modifiées, comme les tableaux de bord de départ ; modifiée, une action fournie est stockée avec sa clé `builtin` (une par compte) ; retirée, elle est stockée masquée, pour ne pas revenir. Seule « Résumer » existe dans ce lot ; « Fiche de révision » (sortie « nouvelle fiche ») vient au lot 2, « Bilan du mois » (sur un espace) au lot 3. La table a déjà les colonnes `output` et `icon` pour ces lots ; l'icône n'est pas encore choisie à l'écran.
- **Portée** : toutes les fiches, les fiches d'un type ou celles d'un espace (un seul des deux, vérifié par la base). Une action part avec son type ou son espace. Les actions sont dans la sauvegarde ; à l'import en ajout, une action fournie déjà modifiée ici reste telle quelle.
- **Typographie de la Mémoire** (corrigé au passage) : le nettoyage des citations retirait l'espace avant « : ; ! ? », que le français demande ; il ne le retire plus qu'avant « . , ) ».

## Étape 7, lot 2 : sorties « nouvelle fiche » et « propositions »

- **Nouvelle fiche, créée par la personne** : la réponse s'affiche d'abord, puis « Créer la fiche » la crée. Rien n'est créé sans un geste (8.4 : une création se valide), et la réponse peut être relancée ou élargie avant. Titre : « <nom de l'action> : <titre de la fiche> », sans appel de plus à l'IA. Contenu : la réponse convertie en paragraphes, listes et gras ; une citation d'une fiche devient une mention (donc un lien), une citation d'une page ou d'un moment est retirée. La fiche est dans les mêmes espaces que celle de départ et lui est reliée (« liée à »).
- **Type de la nouvelle fiche** : réglable sur l'action (`result_type_id`, migration `20270117000000_ai_action_results.sql`) ; sinon celui de la fiche de départ si c'est un type de la personne, sinon un type proposé dans son espace (une fiche de révision d'une compétence ne peut pas être une compétence), sinon un type quelconque ; sans aucun type à elle, l'app le dit.
- **Propositions en deux temps** : la Mémoire suit la consigne et dit en clair ce qu'elle changerait (la personne lit le pourquoi, avec les citations), puis un appel structuré traduit cette réponse en changements : valeurs de champs (n'importe lequel, l'ancienne valeur montrée ; une valeur identique n'est pas proposée ; pas le niveau d'une compétence) et liens vers les fiches qu'elle a lues (5 au plus). Ils sont stockés comme ceux d'Étoffer, avec un genre à eux (`action` dans `store_entry_proposals`, qui accepte un champ déjà rempli, ce qu'Étoffer ne fait toujours pas), et passent par le même panneau, titré du nom de l'action (gardé dans la note de l'aperçu). Les réglages « L'IA applique seule » valent pour eux comme pour Étoffer. Le texte de la fiche n'est pas réécrit par une action : « Réécrire proprement » ou une nouvelle fiche le font.
- **« Fiche de révision » fournie** : sortie « nouvelle fiche », base seulement : l'essentiel en quelques points, puis 5 questions suivies de leur réponse.

## Étape 7, lot 3 : actions sur un espace, proposées par la création guidée

- **Une cible de plus, pas un second système** : une action vise des fiches ou un espace entier (`target`, migration `20270118000000_space_actions.sql`). Sur un espace : celui-ci ou chaque espace, une période (7, 30 ou 365 derniers jours, ou tout), une réponse ou une nouvelle fiche ; pas de propositions (il n'y a pas de fiche à changer), pas de type. La base le vérifie.
- **Une période glissante** plutôt que « le mois en cours » : « Bilan du mois » lancé le 2 du mois parle des 30 derniers jours, pas de deux jours. Les jours comptent la date locale de la personne.
- **L'espace lu d'abord** : comme la fiche d'une action sur une fiche, la Mémoire reçoit l'espace déjà lu : ses séances de la période (40 au plus, avec leur extrait et leurs difficultés), leur nombre et le temps noté, et l'arbre de ses compétences ; les séances sont citables. Puis la boucle d'outils habituelle si la consigne demande plus.
- **Nouvelle fiche d'un espace** : dans l'espace, du type de l'action, sinon d'un type proposé dans l'espace ; titrée « <action> : <espace> (<date du jour>) » pour qu'un bilan de chaque mois ne porte pas le même titre ; reliée à rien (les séances citées deviennent des mentions).
- **Création guidée** : l'IA propose 1 à 3 actions (4 au plus), chacune sur l'espace (avec sa période), sur les fiches d'un type proposé ou sur toutes les fiches de l'espace, réponse ou nouvelle fiche, base ou base et connaissance générale ; jamais une action fournie par l'app. Elles sont cochées dans la revue, comme les widgets ; une action sur un type décoché part avec lui. Une action « sur toutes les fiches » est enregistrée sur les fiches de cet espace. Créées dans la même transaction que l'espace (`create_space_with_types`).
- **Appel à la Mémoire** : les paramètres d'une action (fiche ou espace, période, sortie, nom) passent ensemble, en un objet, de l'app au Worker.

## Étape 7, lot 4 : automatisations

- **Le besoin d'abord** : la spec reportait les automatisations jusqu'à un besoin réel. Il est apparu (« quand je commence une compétence, qu'elle passe toute seule en cours »), et ce lot en fait une brique générale plutôt qu'un cas codé pour les compétences : une règle « quand… alors… » sur un type, que la personne écrit ou que la création guidée propose, pour tout domaine (un morceau travaillé passe « En cours », un livre « Lu » n'est plus « À lire »).
- **Peu de choses** : deux déclencheurs (« j'y travaille », « un champ prend une valeur ») et un seul effet (un champ à choix prend une valeur, depuis des valeurs données ou non). Pas de date « aujourd'hui » : la base ne connaît pas le fuseau de la personne, et aucun besoin ne l'a demandée. Pas d'action IA lancée par une règle : rien ne tourne en arrière-plan sans qu'elle le voie.
- **« J'y travaille »** : une séance ou un entraînement relie la fiche (mention, preuve), ou une de ses choses à savoir est cochée. Un lien depuis une autre fiche ne compte pas ; un lien qui existait déjà non plus (une séance réenregistrée ne relance rien).
- **La base fait tourner les règles** (déclencheurs Postgres, migration `20270119000000_automations.sql`), pas l'app : elles valent aussi pour ce que range le Bibliothécaire ou ce que Claude applique par le connecteur. Une règle qui change un champ peut en déclencher une autre, sur quelques niveaux au plus (des règles qui se défont l'une l'autre s'arrêtent). Chaque changement garde l'état d'avant dans l'historique (« Avant une automatisation »). L'import d'une sauvegarde n'en fait tourner aucune : les données reviennent telles qu'elles étaient.
- **Règle fournie** : « Compétence : quand j'y travaille, « Niveau » passe à « En cours » s'il vaut « Pas commencé » ». « En cours » plutôt que « Découverte », comme l'utilisateur l'a dit ; modifiable. Elle tourne tant qu'elle n'est pas modifiée (la base la connaît sans ligne stockée), comme les actions fournies ; retirée, elle est masquée. Un niveau déjà choisi n'est jamais remplacé.
- **Fiche ouverte** : enregistrer un champ relit les champs que la base a gardés (une requête de plus, seulement quand un champ change) ; la page montre ce qu'une règle a changé et le garde dans ce qui reste à enregistrer, sans toucher à ce que la personne a modifié entre-temps.
- **Création guidée** : l'IA propose 0 à 2 règles évidentes, sur les champs à choix des types de l'espace, jamais pour les compétences (la règle fournie le fait) ; le Worker les vérifie (type de l'espace, champ et valeurs qu'il a) et la revue les coche ; une règle suit les champs et les choix renommés, et part si son champ est retiré. Créées dans la même transaction que l'espace.

## Étape 8, lot 1 : navigation au téléphone

- **Regarder avant de découper** : les écrans ont été rendus à 390 px de large (un aperçu local sur des données en mémoire, captures par Edge). Rien ne débordait ; les manques étaient l'accès à la capture (Menu → Aujourd'hui), les fenêtres au milieu de l'écran, loin du pouce, le nom d'un espace coupé, et le glisser-déposer, mal pris en charge au doigt (lot 2).
- **Barre en bas plutôt que barre du haut** : la spec la prévoyait (partie 11). Cinq places : Aujourd'hui, Journal, le +, Chercher, Menu ; les espaces, la corbeille et les réglages restent dans le menu, qui glisse depuis la gauche comme avant. La barre du haut (logo et menu) disparaît : elle prenait une ligne sur chaque écran.
- **Le + fait ce que fait N** : sur « Aujourd'hui », il met le curseur dans la zone de capture ; ailleurs, il ouvre la même fenêtre. Un seul chemin pour raconter, au clavier comme au pouce.
- **Toutes les fenêtres en feuilles du bas** sous 640 px, par le composant commun : aucune fenêtre à reprendre une à une. Au-dessus, elles restent centrées.
- **Encoche et clavier** : `viewport-fit=cover` et des marges `env(safe-area-inset-*)` pour l'app installée ; `interactive-widget=resizes-content` pour que le clavier d'Android réduise la page au lieu de cacher le champ.

## Étape 8, lot 2 : écrans resserrés et toucher

- **« Déplacer vers… » existait déjà** : chaque carte des colonnes et des tier lists a un menu « Déplacer » depuis l'étape 6, pour le clavier. Au doigt, il suffit donc qu'il soit visible : celui des tier lists n'apparaissait qu'au survol, il reste affiché sur un écran tactile (`pointer: coarse`). Le glisser-déposer reste tel quel ; Chrome sur Android le lance d'un appui long.
- **Le tableau devient une liste au téléphone** : à 390 px, un tableau ne montrait que le titre et une colonne coupée. C'est le seul écran dont le balisage change selon la largeur (un crochet `usePhone`, sur `matchMedia`) ; ailleurs, seuls les styles changent. Le tri d'un clic sur un en-tête n'existe pas dans la liste : le tri de la vue (« Modifier la vue ») s'applique.
- **Colonnes** : un aimant de défilement (`scroll-snap`) sous 640 px seulement ; sur PC, la molette et le glisser-déposer gardent un défilement libre.
- **Barre du bas par-dessus le panneau d'une compétence** : le panneau prend tout l'écran du téléphone ; la barre reste visible (le + sert aussi depuis là), le panneau lui laisse la place en bas.

## Étape 8, lot 3 : partager vers DamdiPedia

- **Web Share Target en GET** : le titre, le texte et l'adresse arrivent dans l'adresse de `/partager`, que l'app lit sans service worker de plus. Pas de fichiers ni de photos partagés : il faudrait un POST traité par le service worker, et la capture n'en a pas encore demandé ; une photo d'exercice passe par l'entraînement.
- **Un texte va dans la capture, pas directement dans « À ranger »** : il s'ajoute au brouillon de « Qu'as-tu fait ? » (gardé dans le navigateur), puis « Aujourd'hui » s'ouvre. La personne peut compléter (« lu cet article, retenu que… ») avant de ranger, avec l'IA ou à la main : un seul chemin pour raconter.
- **Un lien YouTube propose l'import** : c'est l'usage attendu (une leçon trouvée sur YouTube). L'espace se choisit sur la page, puis l'import habituel s'ouvre avec l'adresse remplie (sa description, sa transcription cochée d'office) ; rien n'est importé sans un appui. « En faire un récit » reste possible.
- **Applis qui remplissent mal les champs** : YouTube met l'adresse dans `text`, Chrome le titre de la page dans `title` et l'adresse dans `url` ou `text`. Le lien est l'adresse donnée, sinon la première du texte ; un champ déjà contenu dans un autre n'est pas répété.
- **Installation** : Android n'ajoute DamdiPedia à la liste de partage que pour l'app installée, et ne relit le manifeste d'une app déjà installée qu'à sa prochaine mise à jour (parfois un jour) ; réinstaller depuis Chrome l'ajoute tout de suite.

## Étape 9, lot 1 : raconter sans réseau

- **Une file d'attente dans le navigateur plutôt qu'un service worker** : les récits gardés sont dans le `localStorage` de l'appareil, par compte, et l'app les envoie quand elle est ouverte et que le réseau revient (événement `online`, puis un essai toutes les 30 secondes si le serveur ne répond pas). Background Sync, qui enverrait app fermée, n'existe que dans Chrome et demanderait un service worker écrit à la main ; l'app est rouverte assez souvent pour ne pas en avoir besoin.
- **Un récit envoyé une seule fois** : chaque récit gardé reçoit son identifiant dès qu'il est gardé, et la capture est créée avec lui ; un second envoi (réponse perdue, deux onglets) retrouve la capture au lieu d'en créer une autre (`createCapture(text, id)`, conflit 23505 relu). Un verrou Web Locks empêche deux onglets d'envoyer en même temps.
- **Le choix de rangement est gardé** : « Ranger avec l'IA » lance le Bibliothécaire au retour du réseau (les propositions attendent dans « À ranger », rien ne change avant la revue, sauf ce que les réglages laissent faire à l'IA) ; « Ranger moi-même » laisse le récit dans « À ranger », où l'espace se choisit : la liste des espaces n'est pas connue hors ligne.
- **Gardé aussi quand le réseau tombe en route** : le navigateur peut se croire en ligne (Wi-Fi sans Internet, train) ; une erreur réseau à l'envoi garde le récit au lieu d'afficher « Le serveur ne répond pas ».
- **Connexion gardée hors ligne** : sans réseau, Supabase ne peut pas renouveler un jeton expiré (une heure) et donnait « pas de session », ce qui menait à l'écran de connexion. La session reste pourtant dans le navigateur tant qu'elle n'est pas refusée par le serveur ou fermée : l'app s'en sert (`readStoredSession`, clé de stockage par défaut de Supabase, désormais nommée), et l'ouvre tout de suite au lieu d'attendre les essais de renouvellement (jusqu'à 30 secondes). La base revérifie tout au retour du réseau ; une déconnexion efface la session avant de prévenir l'app.
- **Pas de lecture hors ligne des fiches** : les données lues ne sont gardées qu'en mémoire. Les garder sur l'appareil (IndexedDB) est possible plus tard (fait au lot 2) ; l'édition hors ligne demanderait de régler les conflits entre appareils.

## Étape 9, lot 2 : lire sans réseau

- **Le cache des requêtes gardé tel quel** : l'app lit tout par TanStack Query ; son cache est écrit dans IndexedDB (`@tanstack/react-query-persist-client`, avec un stockage écrit pour l'app) et rendu au démarrage, avant la première requête. Aucun écran n'est réécrit : ce qui a été ouvert s'affiche, et le reste dit qu'il n'a pas encore été ouvert sur l'appareil. Pas de copie de toute la base sur le téléphone : elle grossirait sans fin pour des fiches jamais relues hors ligne.
- **Ce qui a déjà été ouvert, pas plus** : rien n'est préchargé. Les espaces, leurs vues et les fiches regardées au moins une fois dans la semaine suffisent pour l'usage visé (relire un morceau, une chose à savoir) ; précharger reste possible si un manque apparaît.
- **IndexedDB, en clone structuré** : pas de JSON à produire à chaque écriture, et plus de place que les quelques mégaoctets de `localStorage`. Écrit au plus une fois par seconde, et aussitôt quand l'app passe en arrière-plan (un téléphone la ferme sans prévenir). Si l'écriture échoue (disque plein, navigateur privé), l'app marche comme avant.
- **Une semaine, par compte, par version** : les requêtes restent une semaine en mémoire comme sur l'appareil (`gcTime`), sinon elles seraient oubliées avant d'être gardées. Le cache n'est rendu qu'au compte qui l'a lu (la session gardée dans le navigateur le dit, même hors ligne) et effacé à la déconnexion. Une nouvelle version de l'app repart d'un cache vide : la forme des données peut changer d'une version à l'autre.
- **Pas gardés** : les liens signés des fichiers et des images (une heure), les recherches tapées une fois, l'historique des versions et les lignes des transcriptions (lourds, peu relus). Une image ne s'affiche donc pas hors ligne.
- **Modifier hors ligne n'est pas bloqué** : une fiche ouverte se modifie, l'enregistrement automatique affiche son échec et réessaie toutes les 4 secondes ; le bandeau dit que les changements attendent le retour du réseau. Ils sont perdus si l'app est fermée avant : garder les modifications sur l'appareil demanderait de régler les conflits entre appareils (édition hors ligne, plus tard).

## Étape 10 : repos GitHub privés

- **Un jeton GitHub à granularité fine, collé par l'utilisateur**, plutôt qu'une connexion « Se connecter avec GitHub ». Une OAuth App de GitHub ne sait pas demander la lecture seule des repos privés (la portée `repo` donne aussi l'écriture) ; une GitHub App le sait, mais ses jetons expirent en 8 heures et demandent un serveur pour les renouveler, plus une app à enregistrer. Le jeton à granularité fine se limite aux repos choisis et au contenu en lecture (« Contents : read »). Le lien de Réglages ouvre le formulaire de GitHub déjà rempli (paramètres d'adresse de GitHub : `name`, `description`, `expires_in=366`, `contents=read`) : il reste à choisir les repos et copier le jeton.
- **Un an, pas « sans fin »** : GitHub permet un jeton sans date de fin mais recommande d'en mettre une. La date donnée par GitHub (en-tête `github-authentication-token-expiration`) s'affiche dans Réglages ; un jeton expiré le dit et en redemande un. Pas de rappel avant l'échéance (jamais de notification, spec 15).
- **Chiffré par le Worker, illisible ailleurs** : le navigateur envoie le jeton au Worker (`/github/token`), qui le vérifie auprès de GitHub (`GET /user`), le chiffre (AES-GCM 256, l'identifiant du compte en donnée associée : une copie sur un autre compte ne s'ouvre pas) et le range dans `github_accounts` avec les droits de l'utilisateur. La clé, `REPO_TOKEN_KEY`, est un secret du Worker (secret GitHub du dépôt, passé au déploiement ; GitHub refuse les noms de secret en `GITHUB_`). L'app ne lit que le compte, la date de fin et la date du dernier jeton ; une sauvegarde ne contient que le texte chiffré, et `github_accounts` n'est pas dans l'export (un jeton se redonne, il ne se restaure pas). Supabase Vault aurait aussi chiffré, mais le jeton y redevient lisible par toute fonction que l'app peut appeler.
- **Avec un jeton, le Worker lit les repos** (`/github/repo`), privés compris, et avec 5 000 appels par heure au lieu de 60 ; sans jeton, le navigateur les lit comme avant (le Worker sortirait par des adresses de Cloudflare partagées, vite limitées sans compte). Le code de lecture est partagé (`packages/shared/src/github.ts`). Le README d'un repo lu avec le jeton vient de l'API de GitHub, raw.githubusercontent.com ne le donnant pas sans en-tête d'autorisation. Un repo dit « privé » sous son champ.
- **Un repo introuvable lu avant le jeton est relu** dès qu'on ouvre sa fiche (il était peut-être privé), sans attendre la semaine habituelle.
- **Fichiers à la demande** (Mémoire, Claude) : avec le jeton, par l'API de GitHub (`contents`, en brut) ; si GitHub le refuse, le fichier public est relu sans lui, et pour un repo privé l'IA dit que le jeton est à remplacer. Le jeton n'est ouvert qu'au premier fichier demandé.
- **Jeton refusé** (expiré, supprimé sur GitHub, clé changée) : sous un champ, ce qui avait été lu reste affiché (relu sans le jeton, un repo privé paraîtrait supprimé, et l'IA perdrait son README) et l'app dit de remplacer le jeton.
- **La Mémoire reçoit la liste des repos de la base** (retour de test du 2026-12-29 : « Que fait le fichier principal de mon repo tank-game ? » ne trouvait rien). Une adresse dans un champ n'est pas cherchable par ses mots (la recherche plein texte de Postgres en fait un seul jeton d'adresse), et l'IA ne connaissait un repo qu'en lisant d'abord sa fiche. Le premier message donne donc ses repos (au plus 30), chacun avec le titre de sa fiche ; la fonction `github_links()` donne les liens GitHub des fiches hors corbeille, et le Worker les ramène au repo avec la même règle que l'app (`githubRepoRef`). Un repo dont plus aucune fiche ne contient le lien n'est pas nommé. `read_repo` (Mémoire et Claude) accepte aussi le nom seul (« tank-game ») quand un seul repo de la base le porte, rend les fiches qui le contiennent (pour les citer), et pour un repo inconnu donne la liste des repos de la base. Plutôt qu'indexer les adresses dans la recherche : la liste est courte, et la recherche de fiches resterait polluée par des morceaux d'adresses.
