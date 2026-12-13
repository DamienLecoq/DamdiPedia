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
  ai: 'IA',
  aiIntro:
    'Vérifie que le serveur de l’app joint bien Gemini. Le test utilise un appel de ton quota gratuit.',
  aiTest: 'Tester l’IA',
  aiTesting: 'Test en cours…',
  aiModel: 'Modèle :',
} as const;
