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
