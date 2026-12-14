export const navText = {
  label: 'Navigation principale',
  menu: 'Menu',
  today: 'Aujourd’hui',
  journal: 'Journal',
  spaces: 'Espaces',
  noSpace: 'Aucun espace pour l’instant.',
  newSpace: 'Nouvel espace',
  search: 'Chercher',
  searchShortcut: 'Ctrl K',
  settings: 'Réglages',
} as const;

export const todayText = {
  greeting: 'Salut !',
} as const;

export const journalText = {
  title: 'Journal',
  empty: 'Tes séances apparaîtront ici. Raconte la première sur « Aujourd’hui ».',
  filter: 'Espace',
  allSpaces: 'Tous les espaces',
  emptyFiltered: 'Aucune séance dans cet espace pour l’instant.',
  noDate: 'Sans date',
} as const;

export const searchText = {
  title: 'Chercher',
  empty: 'La recherche et la palette Ctrl+K arrivent avec tes premières fiches.',
} as const;

export const notFoundText = {
  title: 'Page introuvable',
  body: 'Cette adresse ne mène nulle part.',
  back: 'Revenir à Aujourd’hui',
} as const;

export const configText = {
  title: 'Configuration manquante',
  intro: 'L’application ne peut pas démarrer : ces variables sont absentes ou invalides.',
  localHelp: 'En local, copie',
  localHelpTo: 'vers',
  localHelpEnd: 'et remplis les valeurs. En production, ce sont les variables GitHub Actions (voir',
} as const;

export const authText = {
  title: 'Connexion',
  emailLabel: 'Adresse e-mail',
  sendCode: 'Recevoir un code',
  sending: 'Envoi…',
  codeSentTo: 'Code envoyé à',
  codeValidity: 'Il est valable une heure.',
  codeLabel: 'Code reçu par e-mail',
  signIn: 'Se connecter',
  verifying: 'Vérification…',
  changeEmail: 'Changer d’adresse',
  tooManyRequests: 'Trop de demandes de code. Réessaie dans quelques minutes.',
  cannotSend: 'Impossible d’envoyer un code à cette adresse. As-tu bien un compte ?',
  wrongCode: 'Code incorrect ou expiré. Vérifie-le, ou demande un nouveau code.',
} as const;

export const settingsText = {
  title: 'Réglages',
  account: 'Compte',
  signedInAs: 'Connecté avec',
  signOut: 'Se déconnecter',
  types: 'Types de fiches',
  typesIntro: 'Les modèles de tes fiches (Morceau, Jeu, Notion…) et leurs champs.',
  manageTypes: 'Gérer les types',
  archivedSpaces: 'Espaces archivés',
  archivedIntro: 'Ils n’apparaissent plus dans la barre latérale. Leurs fiches restent intactes.',
  aiTest: 'Tester l’IA',
  aiTesting: 'Test en cours…',
  aiModel: 'Modèle :',
  aiTestHint: 'Vérifie que l’app joint bien Gemini. Le test compte pour 1 appel.',

  aiProfile: 'Ce que l’IA sait de toi',
  aiProfileIntro:
    'Quelques lignes sur toi : tes activités, ton niveau, tes objectifs. L’IA les lit avant chaque tâche pour mieux te comprendre.',
  aiProfileLabel: 'Tes notes pour l’IA',
  aiProfilePlaceholder:
    'Par exemple : je joue de la guitare depuis deux ans, surtout du folk. J’apprends le japonais, niveau débutant.',
  aiProfileCount: (count: number, max: number) => `${count} / ${max} caractères`,
  save: 'Enregistrer',
  saving: 'Enregistrement…',
  saved: 'Enregistré',

  validation: 'Ce que l’IA fait seule',
  validationIntro:
    '« À valider » : tu vérifies chaque proposition avant. « Automatique » : c’est fait tout de suite, et tu peux toujours annuler.',
  modes: { confirm: 'À valider', auto: 'Automatique' },
  policyCreate: 'Créer une fiche',
  policyUpdate: 'Remplir ou changer des champs',
  policyLink: 'Relier des fiches',
  policyRewrite: 'Réécrire le contenu, type par type',
  policyFixed:
    'Toujours : ta séance est rangée tout de suite, et un champ ajouté à un type attend ta validation.',
  enrich: 'Proposer « Étoffer »',
  enrichIntro:
    'Après une modification, un bouton « ✨ Étoffer » apparaît quelques secondes à côté de « Enregistré ». Choisis les types où il est utile.',
  noTypes: 'Crée d’abord un type de fiche.',

  usage: 'Consommation IA du jour',
  usageIntro: (time: string) =>
    `Le quota gratuit de Gemini repart à zéro chaque jour vers ${time}.`,
  usageEmpty: 'Aucun appel à l’IA aujourd’hui.',
  usageCalls: (count: number) => (count === 1 ? '1 appel' : `${count} appels`),
  usageFailed: (count: number) => (count === 1 ? ', dont 1 en échec' : `, dont ${count} en échec`),
  usageTotal: 'Total',
  features: {
    librarian: 'Bibliothécaire (rangement)',
    space_questions: 'Création d’espace',
    space_proposal: 'Création d’espace',
    enrich: 'Étoffer',
    rewrite: 'Réécriture',
    ai_test: 'Test de l’IA',
  } as Record<string, string>,
  otherFeature: 'Autre',
} as const;
