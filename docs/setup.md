# Mise en route

Ce guide prépare les comptes et les réglages dont l'étape 0 a besoin pour tourner en production. Compter environ une heure.

Les valeurs secrètes ne vont jamais dans le dépôt. Elles vivent dans Supabase, Cloudflare, les secrets GitHub et deux fichiers locaux ignorés par git (`apps/web/.env.local` et `workers/api/.dev.vars`).

Garder sous la main un gestionnaire de mots de passe pour noter les valeurs au fur et à mesure.

## 0. Sur le PC

### 0.1 Passer à Node.js 26

Le PC a Node 22.21, installé avec l'installeur officiel. react-router exige au moins la 22.22, et Node 22 ne sera plus maintenu après le 30 avril 2027. On passe donc directement à la version LTS actuelle, Node 26, que la CI utilise aussi (`.nvmrc`).

1. Arrêter ce qui tourne dans les terminaux (`npm run dev`, `npm run dev:api`) avec Ctrl+C, puis fermer VS Code.
2. Ouvrir PowerShell (menu Démarrer → « PowerShell ») et lancer :

   ```powershell
   winget install --id OpenJS.NodeJS.LTS --exact
   ```

   - Si winget demande d'accepter les conditions des sources, répondre `Y`.
   - Accepter la demande d'autorisation de Windows.
   - Node 26 remplace Node 22 dans `C:\Program Files\nodejs`.

   Sans winget : télécharger `node-v26.15.0-x64.msi` sur https://nodejs.org/dist/latest-v26.x/ et le lancer. Garder les choix par défaut, mais **laisser décochée** la case « Automatically install the necessary tools » : ces outils de compilation sont lourds et inutiles ici.
3. Fermer PowerShell, en ouvrir un nouveau et taper `node -v`. Attendu : `v26.15.0` ou plus récent. S'il affiche encore `v22`, redémarrer Windows.

### 0.2 Installer les dépendances du projet

1. Ouvrir le dossier du dépôt dans VS Code, puis Terminal → New Terminal. Le terminal s'ouvre à la racine du dépôt, dans `…\git_repo\DamdiPedia`.
2. Lancer :

   ```powershell
   npm ci
   ```

   `npm ci` supprime `node_modules`, puis réinstalle exactement les versions de `package-lock.json`, outil Supabase compris. Compter moins d'une minute.
   - Attendu : « added … packages » et « 4 moderate severity vulnerabilities ». Ces quatre failles viennent d'un outil qui ne sert qu'au build de l'app installable (voir `docs/decisions.md`, lot 8) : sans risque.
   - Le seul avertissement restant, `npm warn deprecated node-domexception`, vient d'une dépendance de Wrangler : sans gravité.
   - Une erreur `EPERM` ou `EBUSY` veut dire qu'un programme garde un fichier ouvert dans `node_modules`. Arrêter les serveurs de dev, fermer les autres fenêtres VS Code, puis relancer.
3. Vérifier que tout marche avec Node 26 :

   ```powershell
   npm run lint
   npm run typecheck
   npm test
   npm run build
   ```

   Attendu : aucune erreur. Les tests affichent « 526 passed | 83 skipped » (app : les 83 tests d'intégration attendent la base locale, voir 0.3), « 374 passed | 16 skipped » (API : 16 tests d'intégration, de même), « 186 passed » (code partagé) puis « 6 passed | 1 skipped » (sauvegarde : son test d'intégration, de même), et le build se termine par « built in … ». En cas d'échec, garder le message d'erreur.

### 0.3 Docker Desktop (facultatif)

Docker Desktop est déjà installé. Il ne sert qu'à lancer les tests de la base sur le PC. La CI les lance de toute façon à chaque push.

1. Menu Démarrer → Docker Desktop. Attendre qu'il affiche « Engine running » en bas à gauche, une minute environ.
2. Dans un terminal, `docker version` doit afficher une partie « Server ». S'il n'affiche que « Client » suivi d'une erreur, le moteur n'a pas fini de démarrer.
3. Tester la base :

   ```powershell
   npm run db:start   # la première fois, télécharge l'image Postgres : quelques minutes
   npm run db:test    # attendu : « All tests successful. », « Tests=691 », « Result: PASS »
   npm run db:stop    # arrête la base et libère la mémoire
   ```

4. Tester la couche de données de l'app et le Worker `api` contre la base (facultatif, la CI le fait aussi) :

   ```powershell
   npm run db:start:api      # la base, plus la connexion (Auth), l'API REST et le stockage des fichiers : quelques minutes la première fois
   npm run test:integration  # attendu : « 83 passed » (app), « 16 passed » (Worker api), puis « 1 passed » (sauvegarde)
   npm run db:stop
   ```

Si Docker Desktop demande de mettre WSL à jour : lancer `wsl --update` dans un terminal, puis redémarrer Docker Desktop.

## 1. Supabase

### 1.1 Créer le projet

1. supabase.com → **New project**, plan gratuit, région Europe (Paris ou Francfort).
2. Mot de passe de la base : le générer et le noter.
3. Noter :
   - la **référence du projet** : Project Settings → General → Project ID (20 lettres) ;
   - la **clé publishable** : Project Settings → API Keys, elle commence par `sb_publishable_`. Elle est publique par nature et peut aller dans le front.

Les clés `sb_secret_…` ne servent pas à l'étape 0 : ne les copier nulle part.

### 1.2 Envoyer les e-mails par Gmail (obligatoire)

Sans serveur d'envoi à soi, un projet gratuit créé après juin 2026 :

- n'envoie qu'aux membres de l'équipe du projet ;
- est limité à 2 e-mails par heure ;
- ne permet pas de modifier les modèles d'e-mail. L'e-mail ne contiendrait alors qu'un lien, et l'app attend un code.

Le plus simple et gratuit : passer par ton compte Gmail.

1. Compte Google → Sécurité : activer la validation en deux étapes si ce n'est pas déjà fait.
2. myaccount.google.com/apppasswords → créer un mot de passe d'application nommé « DamdiPedia » → copier les 16 caractères, sans les espaces.
3. Supabase → Authentication → Emails → **SMTP Settings** → activer **Enable Custom SMTP** :

   | Champ | Valeur |
   |---|---|
   | Sender email | ton adresse Gmail |
   | Sender name | `DamdiPedia` |
   | Host | `smtp.gmail.com` |
   | Port | `587` |
   | Username | ton adresse Gmail |
   | Password | le mot de passe d'application |

4. Enregistrer : Supabase teste la connexion. La limite passe à 30 e-mails par heure (Authentication → Rate Limits).

### 1.3 Mettre le code dans l'e-mail

1. Authentication → Emails → **Templates** → **Magic Link** :
   - Subject : `Ton code DamdiPedia` ;
   - Body : coller le contenu de `supabase/templates/magic_link.html`.
2. Authentication → Sign In / Providers → **Email** : vérifier **Email OTP Length** = `6` et **Email OTP Expiration** = `3600` (le modèle annonce une heure).

### 1.4 Fermer les inscriptions

Authentication → Sign In / Providers : désactiver **Allow new users to sign up**. Seuls les comptes créés à la main pourront se connecter.

### 1.5 Créer les deux comptes

Authentication → Users → **Add user** → **Create new user**, deux fois, en cochant **Auto Confirm User** :

- ton compte : ton adresse Gmail ;
- le compte de test : la même adresse avec `+test` avant l'arobase, par exemple `prenom.nom+test@gmail.com`. Gmail le livre dans la même boîte, mais pour Supabase c'est un autre compte.

Le formulaire demande un mot de passe : en mettre un long et aléatoire. Il ne servira jamais, l'app se connecte par code.

### 1.6 URL du site

Authentication → URL Configuration → **Site URL** : `https://damdipedia-web.damdipedia.workers.dev`.

- C'est l'adresse qu'aura l'app : le Worker `damdipedia-web` sur le sous-domaine workers.dev du compte Cloudflare, `damdipedia` (voir 3.1).
- Elle n'existe qu'après le premier déploiement, mais Supabase ne vérifie que son format.
- Les e-mails n'ont pas de lien, et Supabase s'en sert par défaut.

### 1.7 Jeton d'accès pour la CI

La CI s'en sert pour appliquer les migrations : `supabase link`, puis `supabase db push`. supabase.com/dashboard/account/tokens → **Generate new token** :

- **Nom** : `github-actions`.
- **Accès** : uniquement le projet DamdiPedia. Pas de « Full access », pas de jeton « legacy ».
- **Expiration** : la plus longue possible (un an). Noter la date, pour remplacer le jeton dans GitHub avant qu'il expire.
- **Permissions** : tout le reste sur « No access ».

  | Permission | Niveau | Pour |
  |---|---|---|
  | Project settings | Read only | `link` |
  | API keys | Read only | `link` |
  | API key secrets | Read only | `link` |
  | Connection pooling | Read only | `db push` (adresse du pooler) |
  | Production branches | Read only | `db push` |
  | Database | Read and write | `db push` : crée un accès temporaire à la base pour appliquer les migrations |

- Ne pas cocher **Database token access** : il sert à utiliser le jeton comme mot de passe de la base, ce que la CI ne fait pas.

Si l'étape « Apply database migrations » échoue avec une erreur 403, Supabase nomme la permission manquante (`missing_permissions`). Le jeton ne se modifie pas : en créer un nouveau qui l'inclut, puis remplacer le secret GitHub.

## 2. Gemini

Tout se passe dans AI Studio, page **Projets** (aistudio.google.com/projects). Elle doit montrer deux projets :

- **Damdipedia**, créé pour la v2, avec 1 clé ;
- **Default Gemini Project**, l'ancien, avec la clé de la v1.

1. **Rester au niveau gratuit.** La colonne « Niveau de facturation » du projet Damdipedia doit afficher **Niveau sans frais**. Ne pas cliquer sur « Configurer la facturation » : le projet passerait en payant.
2. **Copier la clé.** Sur la ligne Damdipedia, cliquer sur **1 clé**, puis copier la clé et la ranger dans le gestionnaire de mots de passe. Elle ira dans le secret GitHub `GEMINI_API_KEY` (partie 4) et dans `workers/api/.dev.vars` (partie 7), nulle part ailleurs.
   - Depuis mai 2026, les nouvelles clés sont limitées d'office à l'API Gemini : il n'y a rien à régler.
   - Si la clé affiche quand même « Unrestricted » : survoler l'étiquette → **Add restrictions** → **Restrict to Gemini API only** → **Restrict key**. L'API refuse les clés sans restriction.
3. **Le modèle est `gemini-3.5-flash-lite`** (Gemini 3.5 Flash Lite) depuis le 2026-12-15. C'est la valeur de la variable GitHub `GEMINI_MODEL` ; la changer demande un redéploiement (relancer la CI). Avant, c'était `gemini-4-hydrogen`, le seul Gemini 4 de texte gratuit (Carbon et Neon ne le sont pas) ; `gemini-3.8-flash` est gratuit aussi. Ces deux-là servent encore à une chose : transcrire les vidéos YouTube, parce qu'ils situent mieux les phrases. Ils sont dans le code (`EXACT_VIDEO_MODELS`, `workers/api/src/transcribe/transcribe.ts`), rien n'est à régler.
4. **Les quotas gratuits ne sont pas publiés** : ils sont visibles seulement dans AI Studio, sur aistudio.google.com/rate-limit.
   - Ils comptent par projet, pas par clé : l'ancien projet a les siens, séparés.
   - Les quotas du jour reviennent à minuit, heure du Pacifique, soit vers 9 h à Paris.
   - Relevé le 2026-12-15 : Gemini 3.5 Flash Lite, **15 requêtes par minute, 500 par jour** ; Gemini 4 Hydrogen et Gemini 3.8 Flash, **5 par minute, 20 par jour** ; 250 000 jetons d’entrée par minute pour les trois. Les appels refusés ou coupés semblent compter aussi. Le projet des évaluations (`GEMINI_EVAL_API_KEY`) a les mêmes limites, à part : une série d’évaluations en prend 6.
5. **Supprimer l'ancienne clé, une fois le Worker `damdipedia-ai-proxy` supprimé (3.3).** Sur la ligne « Default Gemini Project », cliquer sur **1 clé**, puis supprimer la clé par son menu **⋮**. Ne pas le faire si tu utilises cette clé ailleurs. Le projet lui-même peut rester.

   Le proxy v1 laissait n'importe qui consommer le quota de cette clé. Sans restriction, elle est de toute façon refusée par l'API depuis mai 2026.

Confidentialité : depuis l'EEE, les conditions de l'API Gemini (en vigueur depuis le 23 mars 2026) appliquent à l'usage gratuit les règles du payant : Google n'utilise pas les requêtes pour améliorer ses produits. Ces mêmes conditions imposent le niveau payant pour ouvrir l'app à d'autres utilisateurs de l'EEE : le niveau gratuit ne vaut que pour un usage personnel.

## 3. Cloudflare

Tout se passe sur dash.cloudflare.com, dans le compte « Default account ».

### 3.1 Account ID et sous-domaine

1. Menu de gauche : Build → **Compute** → **Workers & Pages**. Adresse directe : dash.cloudflare.com/?to=/:account/workers-and-pages.
2. L'encadré **Account details** est dans la colonne de droite, sous l'encadré « Usage ».
   - **Account ID** : l'identifiant y est tronqué. Pour le copier en entier, au choix :
     - Ctrl+K, taper `Copy account ID`, puis Entrée ;
     - le prendre dans la barre d'adresse : ce sont les 32 caractères juste après `dash.cloudflare.com/`.

     Le ranger dans le gestionnaire de mots de passe : ce sera le secret GitHub `CLOUDFLARE_ACCOUNT_ID`.
   - **Subdomain** : il doit afficher `damdipedia.workers.dev`. Ne pas toucher au crayon à côté : les adresses de l'app dépendent de ce nom (1.6, 4).

### 3.2 Jeton d'API pour la CI

Pour la CI, Cloudflare recommande un jeton de compte (« Account API token », qui commence par `cfat_`) plutôt qu'un jeton personnel.

1. Menu de gauche : Manage account → **Settings** → **Account API tokens**. Adresse directe : dash.cloudflare.com/?to=/:account/api-tokens. Puis **Create Token**.
2. **Nom** : `github-actions`.
3. **Permission policies** : ouvrir la liste **Custom** et choisir le modèle **Edit Cloudflare Workers**. Il permet de déployer des Workers, et rien d'autre.
4. **Ressources** :
   - Account : **Include** → « Default account » ;
   - Zone : **Include** → **All zones from an account** → « Default account ». Le compte n'a pas de domaine, mais le modèle demande ce choix.
5. **Client IP address filtering** : ne rien mettre, car les machines de GitHub changent d'adresse.
6. **Token expiration** : **1 year**. Noter la date, pour remplacer le jeton dans GitHub avant qu'il expire.
7. **Continue to summary** → **Create token**. Copier le jeton tout de suite : il ne s'affiche qu'une fois. Ce sera le secret GitHub `CLOUDFLARE_API_TOKEN`.

### 3.3 Supprimer les Workers de la v1

Ils sont toujours en ligne avec leurs failles (spec, partie 12). Faire `damdipedia-ai-proxy`, puis `damdipedia-github-proxy` :

1. Account home → carte **Workers** → cliquer sur le nom du Worker.
2. Onglet **Settings** → tout en bas, **Delete**.
   - Taper le nom du Worker pour confirmer.
   - Si le bouton n'y est pas : dans la liste de Workers & Pages, menu **⋯** du Worker → **Delete**.

Les secrets qu'ils contenaient disparaissent avec eux (clé Gemini, jeton GitHub, mot de passe d'édition). Mais la clé et le jeton restent valables chez Google et GitHub : d'où les étapes 2.5 et 3.4.

### 3.4 Révoquer le jeton GitHub de la v1

`damdipedia-github-proxy` écrivait dans le dépôt avec un jeton GitHub (son secret `GITHUB_TOKEN`). Supprimer le Worker ne révoque pas le jeton.

1. github.com → photo de profil → **Settings** → **Developer settings** → **Personal access tokens**.
2. Chercher le jeton dans **Fine-grained tokens**, puis dans **Tokens (classic)**. Il est sans doute nommé d'après DamdiPedia, a accès au dépôt DamdiPedia, et sa dernière utilisation date des derniers commits « Update … » de la v1.
3. **Delete**, puis confirmer.

Le premier déploiement créera les deux Workers de la v2 : `damdipedia-web` (l'app) et `damdipedia-api` (l'IA).

## 4. GitHub

Dépôt → Settings → Secrets and variables → **Actions**.

- **Pour un secret** : **New repository secret**. Dans **Name**, mettre le nom exact du tableau. Dans **Secret**, coller la valeur sans espace ni retour à la ligne, puis **Add secret**.
- **Pour une variable** : même principe, dans l'onglet **Variables**, avec **New repository variable**.

Ne rien mettre dans **Environment secrets** : la CI n'utilise que les secrets du dépôt.

Onglet **Secrets** :

| Nom | Valeur |
|---|---|
| `CLOUDFLARE_API_TOKEN` | le jeton de 3.2 |
| `CLOUDFLARE_ACCOUNT_ID` | l'Account ID de 3.1 |
| `SUPABASE_ACCESS_TOKEN` | le jeton de 1.7 |
| `GEMINI_API_KEY` | la clé de 2.1 |
| `GEMINI_EVAL_API_KEY` | une seconde clé Gemini, créée dans AI Studio dans un **autre projet** Google : les évaluations de la CI l’utilisent, et ont ainsi leur propre quota gratuit. Sans elle, les évaluations sont sautées |
| `YOUTUBE_API_KEY` | facultatif : la clé de la partie 10. Sans elle, l'import de playlists YouTube dit qu'il n'est pas configuré |
| `REPO_TOKEN_KEY` | facultatif : la clé de la partie 11. Sans elle, les repos GitHub privés ne se lisent pas |
| `FILE_URL_KEY` | la clé des liens de fichiers (partie 12.4). Sans elle, le déploiement s'arrête |
| `SUPABASE_DB_PASSWORD` | **ne pas l'ajouter.** Le jeton de 1.7 suffit, alors que le mot de passe donne tous les droits sur la base, sans expiration. Seulement en secours, si les migrations n'arrivent pas à passer avec le jeton. |

Onglet **Variables** :

| Nom | Valeur |
|---|---|
| `SUPABASE_PROJECT_REF` | la référence du projet (1.1) |
| `SUPABASE_PUBLISHABLE_KEY` | la clé publishable (1.1) |
| `WORKERS_SUBDOMAIN` | `damdipedia` (3.1) |
| `GEMINI_MODEL` | l'identifiant exact du modèle (2.2) |
| `DEPLOY_ENABLED` | `true`. Elle autorise la CI à déployer : sans elle, le job Deploy est sauté |

Ménage de la v1 :

- supprimer les secrets `VITE_EDIT_PASSWORD`, `VITE_GITHUB_PROXY_URL` et `VITE_AI_PROXY_URL` (icône corbeille) ;
- Settings → Pages → « … » à côté de « Your site is live » → **Unpublish site** ;
- facultatif, une fois le site dépublié : Settings → Environments → supprimer l'environnement de la v1 (`github-pages`).

## 5. Premier déploiement

### 5.1 Avant de commencer

Les parties 1 à 4 sont faites :

- Supabase : SMTP Gmail, modèle d'e-mail, inscriptions fermées, deux comptes, Site URL, jeton ;
- Gemini : la clé ;
- Cloudflare : l'Account ID et le jeton ;
- GitHub : 4 secrets et 5 variables, dont `DEPLOY_ENABLED`.

Les comptes créés en 1.5 avant le premier déploiement ne posent pas de problème. La migration leur donne au passage leur profil, leurs réglages et leurs cinq types système, comme à un compte créé ensuite.

### 5.2 Pousser le code

On crée le commit de l'étape 0, puis on pousse deux branches :

- `v1` : l'archive de l'ancienne app ;
- `main` : la nouvelle.

Le push de `main` lance la CI. Le même commit supprime l'ancien workflow de la v1, qui publiait sur GitHub Pages : il ne tourne plus.

### 5.3 Suivre la CI

1. Dépôt → onglet **Actions** → workflow **CI** → l'exécution du commit. Un rond jaune veut dire en cours, une coche verte réussi, une croix rouge échec.
2. Quatre jobs, environ 4 minutes en tout :

   | Job | Durée | Ce qu'il fait |
   |---|---|---|
   | Lint, types, tests, build | moins d'une minute | vérifie le code et construit l'app |
   | Database (migrations, RLS, generated types, app data layer) | 2 à 4 min | lance Postgres, la connexion et l'API REST sur la machine de GitHub, y applique les migrations, passe les 691 tests de la base, vérifie que les types générés sont à jour, puis passe les tests d'intégration : 83 pour l'app, 16 pour le Worker `api`, 1 pour la sauvegarde |
   | AI evaluations (real Gemini) | une minute environ | trois étapes. « Librarian, capture A1 » raconte à Gemini le récit de référence de la spec (annexe A1) et vérifie ce que le Bibliothécaire en tire. « Guided space creation, games space » demande les questions d'un nouvel espace, puis la proposition pour un espace de jeux vidéo, et vérifie qu'elle ressemble au type Jeu de la spec (annexe A4). « Étoffer and rewriting, Wonderwall » demande à Étoffer de compléter la fiche Wonderwall (capo et tempo tirés de ses notes et d'une séance), puis réécrit ses notes au propre. Chaque étape tourne même si une précédente échoue ; six appels, sur le quota gratuit de la clé `GEMINI_EVAL_API_KEY`, séparé de celui de l’app. Le job ne lance les évaluations que si le push change le Worker `api`, les évaluations ou le code partagé lu par l’IA (sinon : « Rien de l’IA n’a changé : évaluations sautées »). Pour les lancer quand même : Actions, CI, « Run workflow ». Le job renseigne sans bloquer : son échec n'empêche pas le déploiement, il signale que l'IA comprend moins bien (après un changement d'un prompt ou du modèle). Quota épuisé ou Gemini surchargé : le test est sauté, avec un avertissement ; après « quota du jour atteint », les évaluations suivantes du job sont sautées sans appeler Gemini |
   | Deploy | moins d'une minute, après les deux autres | applique la migration à Supabase, déploie les deux Workers, puis vérifie qu'ils répondent (5.5) |

   Dans le job Database, l'étape « Run pgTAP tests » doit afficher « All tests successful. » et « Result: PASS ».
3. En cas de croix rouge : cliquer sur le job, puis sur l'étape en rouge, et copier le message d'erreur.

### 5.4 Si Deploy est grisé (« skipped »)

`DEPLOY_ENABLED` manque, ou ne vaut pas exactement `true`.

1. Settings → Secrets and variables → Actions → onglet **Variables** : ajouter ou corriger `DEPLOY_ENABLED` = `true`.
2. Actions → **CI** dans la liste de gauche → bouton **Run workflow** → Branch : `main` → **Run workflow**.

### 5.5 Suivre le job Deploy

| Étape | Attendu | Si elle échoue |
|---|---|---|
| Check deployment settings | rien de particulier | le message nomme les secrets ou variables manquants : les ajouter, puis relancer |
| Build web app | « built in … » | copier l'erreur |
| Check the bundle for secrets | « Aucun secret trouvé dans … » | rien n'est déployé. Le message nomme le fichier et le type de secret, jamais sa valeur : le copier |
| Apply database migrations | la migration `20261212000000_init.sql` est appliquée | erreur 403 avec `missing_permissions` : revoir le jeton Supabase (1.7). Autre erreur : copier le message |
| Deploy the api Worker | « Deployed damdipedia-api … », puis son adresse | erreur d'authentification (code 10000) : revoir le jeton ou l'Account ID Cloudflare (3.1, 3.2). Erreur qui cite `damdipedia-fichiers` : le bucket R2 manque (12.2) |
| Deploy the web Worker | « Deployed damdipedia-web … », puis son adresse | même chose |
| Smoke test | `{"ok":true}`, puis « Application : https://damdipedia-web.damdipedia.workers.dev » | ouvrir https://damdipedia-api.damdipedia.workers.dev/health : le message nomme ce qui manque |

Pour relancer après une correction : sur la page de l'exécution, **Re-run jobs** → **Re-run failed jobs**. La relance prend en compte les nouvelles valeurs des secrets et des variables.

Une fois le déploiement réussi :

- Cloudflare → Workers & Pages affiche `damdipedia-web` et `damdipedia-api` ;
- chaque push sur `main` redéploie automatiquement, une fois les vérifications passées.

## 6. Vérifier que l'étape 0 est finie

### 6.1 Sur le PC fixe

1. Ouvrir https://damdipedia-web.damdipedia.workers.dev : l'écran **Connexion** s'affiche.
2. **Adresse e-mail** : ton adresse Gmail → **Recevoir un code**.
3. L'e-mail « Ton code DamdiPedia » arrive, envoyé par ton propre Gmail sous le nom DamdiPedia. S'il n'est pas là au bout d'une minute, regarder dans les spams, puis revoir le SMTP (1.2).
4. Saisir les 6 chiffres → **Se connecter** → la page **Aujourd'hui** s'affiche.
5. Barre latérale → **Réglages** → section IA → **Tester l'IA**. Attendu : une phrase en français, suivie de « Modèle : gemini-3.5-flash-lite ».
6. Fermer l'onglet et le rouvrir : on est toujours connecté.

Messages possibles :

| Message | Cause |
|---|---|
| « Impossible d'envoyer un code à cette adresse. As-tu bien un compte ? » | l'adresse n'a pas de compte (1.5), ou Gmail refuse l'envoi (1.2) |
| « Trop de demandes de code. Réessaie dans quelques minutes. » | limite d'envoi atteinte : attendre |
| « Code incorrect ou expiré. … » | code mal tapé, ou demandé il y a plus d'une heure : en redemander un |
| « Le serveur ne répond pas. Vérifie ta connexion. » | l'API est injoignable : revoir le job Deploy |
| « Quota IA du jour atteint (retour vers 9 h). … » | quota gratuit du jour épuisé : réessayer après 9 h |
| « Trop de demandes à l'IA en ce moment. Réessaie dans une minute. … » | quota gratuit de la minute atteint : attendre une minute |
| « L’IA est surchargée ou trop lente en ce moment. … » | Gemini a répondu 500, 503 ou 504, ou rien en 90 s : réessayer quelques minutes plus tard |
| « L'IA n'a pas répondu. Réessaie plus tard. » | Gemini a refusé l'appel : revoir `GEMINI_API_KEY` et `GEMINI_MODEL`. Le détail est dans les journaux du Worker : Cloudflare → Workers & Pages → `damdipedia-api` → journaux (Logs ou Observability) |
| « Origine non autorisée. » | l'app n'est pas à l'adresse attendue par l'API |

### 6.2 Sur le portable

Même chose. Les deux sessions restent ouvertes en même temps.

### 6.3 Avec le compte de test

1. Réglages → **Se déconnecter**.
2. Se connecter avec l'adresse `+test`. Le code arrive dans la même boîte.
3. L'app est vide. Elle l'est aussi pour ton compte à ce stade : il n'y a encore rien à afficher.
4. La vraie preuve de l'isolement, ce sont les tests du job **Database** : ceux de la base et les tests d'intégration. Ils vérifient, à chaque push, que :
   - le second compte ne voit, ne modifie et ne supprime rien du premier ;
   - il ne peut rien créer au nom du premier ;
   - un visiteur non connecté ne lit rien.
5. Se déconnecter, puis revenir sur ton compte.

### 6.4 Aucun secret dans le bundle

- Dans le job Deploy, l'étape « Check the bundle for secrets » est verte. Elle compare le bundle aux vraies valeurs des secrets de la CI.
- Vérification à la main, facultative :
  1. Dans l'app, F12 → onglet **Sources** (Chrome) ou **Débogueur** (Firefox) → fichier `assets/index-….js`.
  2. Ctrl+F : `AIza`, `cfat_` et `sbp_` ne doivent rien trouver.

  Deux résultats sont normaux :

  - `sb_publishable_…` : la clé publique, publique par nature ;
  - `sb_secret_`, une seule fois, dans un test de la bibliothèque Supabase (`startsWith(…)`) qui repère les clés secrètes : ce n'est pas une clé. Une vraie clé serait `sb_secret_` suivi d'une longue suite de caractères.

Quand tout est bon, l'étape 0 est finie et l'étape 1 peut commencer (spec, partie 14).

## 7. Développer en local

1. Copier `apps/web/.env.example` en `apps/web/.env.local` :
   - `VITE_SUPABASE_URL` : `https://<référence>.supabase.co` ;
   - `VITE_SUPABASE_PUBLISHABLE_KEY` : la clé publishable ;
   - `VITE_API_URL` : `http://localhost:8787`.
2. Copier `workers/api/.dev.vars.example` en `workers/api/.dev.vars` :
   - la même URL et la même clé ;
   - `ALLOWED_ORIGINS` : `http://localhost:5173` ;
   - le modèle et la clé Gemini ;
   - facultatif, la clé YouTube de la partie 10 (`YOUTUBE_API_KEY`) pour importer des playlists.
3. Lancer l'API avec `npm run dev:api`, puis l'app avec `npm run dev` dans un second terminal. L'app est sur http://localhost:5173.

En local, l'app utilise le projet Supabase de production pour la connexion, avec les mêmes comptes.

Avant de pousser : `npm run lint`, `npm run typecheck`, `npm test` et `npm run build`.

Évaluations de l'IA sur le PC (facultatif, la CI les lance à chaque push sur `main`) : `GEMINI_API_KEY` et `GEMINI_MODEL` dans l'environnement du terminal, puis `npm run eval:librarian` (Bibliothécaire, quatre appels), `npm run eval:setup` (création guidée d'un espace, deux appels), `npm run eval:entry` (Étoffer et réécriture, deux appels), `npm run eval:coach` (parcours du Coach, un appel) `npm run eval:memory` (une question à la Mémoire, sept appels au plus) `npm run eval:source-path` (un parcours depuis une playlist, un appel) `npm run eval:training` (des exercices du Prof et leur correction, six appels) `npm run eval:transcribe` (un cours enregistré de 74 s, transcrit en deux morceaux, deux appels) ou `npm run eval:meaning` (recherche par le sens : huit fiches et sept questions, deux appels), sur le quota gratuit.

Banc d’essai des modèles (comparer des modèles Gemini sur les tâches de l’IA) : GitHub → Actions → **Model benchmark** → **Run workflow**, avec la liste des modèles (par défaut `gemini-3.5-flash-lite,gemini-4-hydrogen,gemini-3.8-flash`). Il tourne sur la clé des évaluations, 17 appels par modèle, et donne la liste des modèles que la clé peut appeler dans le résumé du job. Le résultat est un artefact `bench-…` : `bench-results.json` et la page `bench-report.html`. Un modèle arrêté par son quota du jour se relance seul le lendemain ; `npm run bench:report --workspace @damdipedia/api -- a.json b.json --out page.html` réunit les fichiers de plusieurs lancements.

Base locale, Docker Desktop lancé : `npm run db:start`, puis `npm run db:test`, puis `npm run db:stop`. Pour les tests d'intégration : `npm run db:start:api`, puis `npm run test:integration`.

Après un changement de schéma (nouvelle migration) : `npm run db:types`, base locale lancée, pour régénérer `packages/shared/src/database.types.ts`. La CI échoue si ce fichier n'est pas à jour.

## 8. Sauvegarde quotidienne

Le dépôt privé `damdipedia-sauvegarde` reçoit chaque jour une sauvegarde complète : la base, les fichiers joints et l'export Markdown de chaque compte. Son workflow, « Sauvegarde quotidienne », a besoin de deux secrets que seul le propriétaire du projet Supabase peut lire, et des trois secrets du jeton R2 (partie 12.3) pour les fichiers joints. La source du workflow est dans `tools/backup/repo`, la restauration dans `docs/restauration.md`.

### 8.1 L'adresse de la base

1. Supabase, projet DamdiPedia → bouton **Connect** (en haut) → onglet **Connection String** → méthode **Session pooler**. Ne pas prendre « Direct connection » : les machines de GitHub n'ont pas d'IPv6, et l'adresse directe n'a que de l'IPv6.
2. Copier l'adresse : `postgresql://postgres.<référence>:[YOUR-PASSWORD]@aws-….pooler.supabase.com:5432/postgres`.
3. Remplacer `[YOUR-PASSWORD]` (crochets compris) par le mot de passe de la base, noté en 1.1.
   - Mot de passe perdu : Project Settings → **Database** → **Reset database password**. Sans risque pour l'app et la CI, qui ne s'en servent pas.
   - S'il contient des caractères spéciaux (`@`, `:`, `/`, `#`, `?`), en générer un nouveau fait seulement de lettres et de chiffres : sinon l'adresse se lit mal.

### 8.2 La clé secrète

Project Settings → **API Keys** → partie **Secret keys** → **Add new secret key** → nom `sauvegarde` → copier la clé (`sb_secret_…`). Une clé à part se révoque seule, sans toucher au reste.

### 8.3 Les mettre dans le dépôt de sauvegarde

Dans un terminal (VS Code ou PowerShell), deux commandes. Chacune demande la valeur : la coller, puis Entrée. Rien ne s'affiche pendant le collage, c'est normal.

```powershell
gh secret set SUPABASE_DB_URL --repo DamienLecoq/damdipedia-sauvegarde
gh secret set SUPABASE_SECRET_KEY --repo DamienLecoq/damdipedia-sauvegarde
```

Si `gh` n'est pas reconnu : `& "C:\Program Files\GitHub CLI\gh.exe"` à la place de `gh`. Sans terminal : sur GitHub, dépôt `damdipedia-sauvegarde` → Settings → Secrets and variables → Actions → **New repository secret**, avec les mêmes noms.

La variable `SUPABASE_URL` (publique) est déjà en place.

### 8.4 Vérifier

Dépôt `damdipedia-sauvegarde` → Actions → « Sauvegarde quotidienne » → **Run workflow**. En deux à cinq minutes, un commit « Sauvegarde du … » apparaît, avec `base/`, `stockage/` et `export/`.

| Message de l'étape en échec | Cause |
|---|---|
| « Réglages manquants : … » | un secret manque ou est mal nommé (8.3) |
| `password authentication failed` | mot de passe faux dans l'adresse (8.1) |
| `network is unreachable` ou `no route to host` | adresse directe au lieu du pooler de sessions (8.1) |
| `Invalid API key` ou `signature verification failed` | clé secrète fausse ou révoquée (8.2) |
| « Bucket damdipedia-fichiers introuvable sur R2 » | `R2_ENDPOINT` faux, ou bucket créé avec une juridiction (12.2, 12.3) |
| « … illisible sur R2 : accès refusé » | jeton R2 faux, révoqué, ou sans droit sur le bucket (12.3) |

GitHub envoie un e-mail si une sauvegarde planifiée échoue.

## 9. Connecteur Claude

Le connecteur est la route `/mcp` du Worker `api` : `https://damdipedia-api.damdipedia.workers.dev/mcp`. Claude s'y connecte par le serveur OAuth de Supabase Auth, qu'il faut activer une fois.

### 9.1 Activer le serveur OAuth

Supabase → Authentication → **OAuth Server** :

- activer le serveur OAuth (**Enable the Supabase OAuth Server**) ;
- **Authorization Path** : `/oauth/consent`. C'est la page de l'app qui demande ton accord ;
- activer l'enregistrement dynamique des clients (**Allow Dynamic OAuth Apps**) : Claude s'enregistre seul ;
- vérifier que **Site URL** est l'adresse de l'app (1.6).

### 9.2 Ajouter le connecteur dans Claude

Sur claude.ai (web ou application de bureau) :

1. Ouvrir Réglages → **Connecteurs** → **Ajouter un connecteur personnalisé**.
2. Nom : `DamdiPedia`. Adresse : celle de 9 (elle est aussi dans les Réglages de l'app, carte « Connecteur Claude »).
3. **Se connecter** : l'app s'ouvre, puis demande « Autoriser Claude ? ». Répondre **Autoriser**.

Le connecteur sert ensuite aussi dans l'application mobile. Pour couper l'accès : Réglages de l'app → « Connecteur Claude » → **Retirer l'accès**.

## 10. Import de playlists YouTube

L'app importe une playlist YouTube en fiches « Leçon vidéo » (un espace → « Plus » → « Importer une playlist YouTube »). Le Worker `api` lit la playlist avec l'API YouTube Data, qui demande une clé. Elle est gratuite : 10 000 unités par jour, et une playlist de 50 vidéos en coûte 2.

### 10.1 Créer la clé

Sur console.cloud.google.com, avec le compte Google de la clé Gemini :

1. En haut à gauche, choisir le projet de la clé Gemini (partie 2), ou en créer un.
2. Menu ☰ → **APIs & Services** → **Library**. Chercher « YouTube Data API v3 », l'ouvrir, puis **Enable**.
3. Menu ☰ → **APIs & Services** → **Credentials** → **Create credentials** → **API key**.
4. Sur la clé créée, **Edit API key** (ou son nom) :
   - **Application restrictions** : **None** (le Worker appelle depuis les serveurs de Cloudflare, sans adresse fixe) ;
   - **API restrictions** : **Restrict key** → cocher seulement **YouTube Data API v3** ;
   - **Save**.
5. **Show key**, la copier et la ranger dans le gestionnaire de mots de passe.

### 10.2 La donner au Worker

GitHub → dépôt → Settings → Secrets and variables → **Actions** → onglet **Secrets** → **New repository secret** : nom `YOUTUBE_API_KEY`, la clé en valeur (comme en partie 4). Le prochain déploiement la passe au Worker `api`. Pour ne pas attendre : Actions → dernier lancement de **CI** sur `main` → **Re-run all jobs**.

Vérifier : dans un espace, « Plus » → « Importer une playlist YouTube », coller l'adresse d'une playlist publique (elle contient `list=`) → **Lire la playlist** : son titre et ses vidéos s'affichent.

## 11. Repos GitHub privés

Pour lire des repos privés, l'utilisateur donne à DamdiPedia un jeton GitHub en lecture seule (Réglages → GitHub). Le Worker `api` le garde chiffré avec une clé à lui, `REPO_TOKEN_KEY` : 32 octets aléatoires en base64. Sans elle, « Enregistrer le jeton » répond que ce n'est pas configuré.

### 11.1 Créer la clé et la donner au Worker

Elle est déjà créée (le 2026-12-28). Pour la recréer (machine neuve, clé perdue), dans un terminal où `gh` est connecté au dépôt :

```bash
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | gh secret set REPO_TOKEN_KEY
```

La valeur ne s'affiche pas. Le prochain déploiement la passe au Worker `api`. Changer la clé rend illisibles les jetons gardés : chaque utilisateur en redonne un dans Réglages.

### 11.2 Vérifier

Réglages → GitHub → **Créer le jeton sur GitHub** : le formulaire de GitHub s'ouvre, rempli (nom « DamdiPedia », « Contents » en lecture seule). Choisir les repos, **Generate token**, copier le jeton, le coller dans **Jeton GitHub**, puis **Enregistrer le jeton** : la carte dit « Relié à GitHub : <compte> » et la date de fin du jeton.

## 12. Fichiers sur Cloudflare R2

Depuis le 2026-12-29, les fichiers joints (PDF, photos, vidéos MP4…) sont sur Cloudflare R2 : 10 Go gratuits, au lieu de 1 Go chez Supabase. Le Worker `api` les écrit et les lit par une liaison, sans clé ; la sauvegarde les lit avec un jeton en lecture seule. Les fichiers déjà dans Supabase passent sur R2 d'eux-mêmes, quand leur compte ouvre l'app.

### 12.1 Activer R2

dash.cloudflare.com → **Storage & databases** → **R2** → **Overview**. La première fois, Cloudflare fait ajouter un abonnement R2 au compte. Il est gratuit jusqu'à 10 Go stockés, un million d'écritures et dix millions de lectures par mois ; au-delà, l'usage est facturé. Cloudflare peut demander un moyen de paiement.

### 12.2 Créer le bucket

Même page → **Create bucket** :

- nom : `damdipedia-fichiers`, exactement : le Worker et la sauvegarde l'attendent ;
- **Location** : laisser le choix automatique (« None » ou « Automatic »). Ne pas prendre **Specify jurisdiction** : un bucket sous juridiction a une autre adresse, que le Worker ne trouverait pas, et la juridiction ne se change plus ensuite ;
- classe de stockage : **Standard**, celle par défaut (« Infrequent Access » fait payer chaque lecture) ;
- **Create bucket**. Rien d'autre à régler : le bucket reste privé (pas d'accès public, pas de domaine).

### 12.3 Le jeton de la sauvegarde

1. Page R2 → partie **Account Details** → **Manage** à côté de **API Tokens** → **Create Account API token**.
2. Nom : `damdipedia-sauvegarde`. Permission : **Object Read only**. Limiter le jeton au bucket `damdipedia-fichiers` (choix des buckets). Durée : sans fin (une sauvegarde qui échoue envoie un e-mail, un jeton expiré se verrait donc).
3. Créer le jeton. La page suivante montre l'**Access Key ID** et la **Secret Access Key**, à copier tout de suite : la seconde ne se réaffiche jamais. L'adresse S3 du compte est `https://<Account ID>.r2.cloudflarestorage.com` ; l'adresse « S3 API » des réglages du bucket, qui finit par `/damdipedia-fichiers`, convient aussi.
4. Dans un terminal, trois commandes. Chacune demande la valeur : la coller, puis Entrée.

```powershell
gh secret set R2_ENDPOINT --repo DamienLecoq/damdipedia-sauvegarde
gh secret set R2_ACCESS_KEY_ID --repo DamienLecoq/damdipedia-sauvegarde
gh secret set R2_SECRET_ACCESS_KEY --repo DamienLecoq/damdipedia-sauvegarde
```

Pour une restauration (`docs/restauration.md`), créer de la même façon un second jeton, en **Object Read & Write**, et le révoquer après.

### 12.4 La clé des liens de fichiers

Les images d'une fiche et « Télécharger » ouvrent des liens signés par le Worker `api`, avec sa clé `FILE_URL_KEY` : 32 octets aléatoires en base64. Elle est déjà créée (le 2026-12-29). Pour la recréer, dans un terminal où `gh` est connecté au dépôt :

```bash
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | gh secret set FILE_URL_KEY
```

La valeur ne s'affiche pas ; le prochain déploiement la passe au Worker. Changer la clé ne perd rien : les liens déjà donnés cessent de marcher, l'app en redemande.

### 12.5 Vérifier

- Une fiche avec une image l'affiche ; un PDF ajouté à une fiche s'ouvre et se télécharge.
- Dépôt `damdipedia-sauvegarde` → Actions → « Sauvegarde quotidienne » → **Run workflow** : elle réussit, et `stockage/files/` garde les fichiers (tableau de la partie 8.4 si elle échoue).
