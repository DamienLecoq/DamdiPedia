import type { SpaceColor } from '../lib/space-colors';

export const spacesText = {
  newTitle: 'Nouvel espace',
  newIntro: 'Un thème que tu suis : Guitare, Japonais, UE5…',
  name: 'Nom',
  namePlaceholder: 'Guitare',
  color: 'Couleur',
  description: 'Une phrase de contexte',
  descriptionPlaceholder: 'Ce que tu fais dans cet espace',
  creating: 'Création…',

  newEntry: 'Nouvelle fiche',
  entries: 'Fiches',
  noEntries: 'Aucune fiche ici pour l’instant. Crée la première avec « Nouvelle fiche ».',
  /** The latest sessions of a space, on its page (plan, line 55). */
  recentSessions: 'Dernières séances',
  allSessions: (count: number) =>
    count === 1 ? 'Voir dans le Journal' : `Les ${count} dans le Journal`,
  settings: 'Réglages de l’espace',
  track: 'Compétences',
  trackIntro:
    'Suis ce que tu apprends : des compétences, avec leurs choses à savoir à cocher au fil des séances.',
  archived: 'Archivé',
  notFound: 'Cet espace n’existe pas, ou plus.',

  settingsTitle: 'Réglages de l’espace',
  backTo: (name: string) => `Retour à ${name}`,
  general: 'Général',
  proposedTypes: 'Types proposés ici',
  proposedTypesIntro:
    'Ils apparaissent en premier quand tu crées une fiche dans cet espace. Un type utilisé ici s’y ajoute tout seul.',
  trainingFormats: 'Formats d’entraînement',
  trainingFormatsIntro:
    '« S’entraîner » propose d’abord ces formats, dans l’ordre où tu les as cochés.',
  noTypes: 'Aucun type de fiche pour l’instant.',
  editType: 'Modifier',
  editTypeNamed: (name: string) => `Modifier le type « ${name} »`,
  archiveTitle: 'Archiver',
  archiveIntro: 'L’espace disparaît de la barre latérale. Ses fiches restent intactes.',
  archive: 'Archiver l’espace',
  unarchive: 'Désarchiver l’espace',
  deleteTitle: 'Supprimer',
  deleteIntro:
    'Possible seulement si chacune de ses fiches est aussi rangée ailleurs. Ces fiches restent dans leurs autres espaces.',
  delete: 'Supprimer l’espace',
  deleteConfirmTitle: (name: string) => `Supprimer l’espace « ${name} » ?`,
  deleteConfirmBody: 'L’espace et ses réglages disparaissent. Aucune fiche n’est supprimée.',
  deleteConfirm: 'Supprimer',
} as const;

/** Guided creation of a space (spec 6.2). */
export const spaceSetupText = {
  withAi: 'Continuer avec l’IA',
  empty: 'Commencer vide',
  startHint:
    'L’IA te pose quelques questions, puis propose les types de fiches de cet espace, des vues pour les voir et les compétences à suivre. Rien n’est créé avant que tu valides.',

  goals: 'Ses objectifs',
  otherGoals: 'Choisir parmi tes objectifs sans espace',

  askingTitle: 'Questions en préparation…',
  asking: 'L’IA prépare quelques questions sur ton espace. Cela prend quelques secondes.',
  questionCount: (index: number, total: number) => `Question ${index} sur ${total}`,
  answer: 'Ta réponse',
  answerHint: 'Entrée pour continuer, Maj + Entrée pour aller à la ligne.',
  examples: 'Exemples à ajouter à ta réponse',
  next: 'Suivant',
  seeProposal: 'Voir la proposition',
  dontKnow: 'Je ne sais pas',
  stop: 'Arrêter les questions',

  proposingTitle: 'Proposition en préparation…',
  proposing:
    'L’IA choisit les types de fiches, leurs champs, des vues et des compétences d’après tes réponses. Cela prend quelques secondes.',
  failedTitle: 'L’IA n’a pas abouti',
  retry: 'Réessayer',

  reviewTitle: 'Vérifie avant de créer',
  reviewIntro:
    'Décoche ce que tu ne veux pas. Tu pourras tout changer plus tard : les types dans « Types de fiches », les vues et les compétences dans l’espace.',
  space: (name: string) => `L’espace « ${name} » sera créé.`,
  nothing:
    'L’IA n’a rien trouvé à proposer. Commence vide : tu ajouteras tes types de fiches plus tard.',
  createType: (name: string) => `Créer le type « ${name} »`,
  reuseType: (name: string) => `Utiliser aussi ton type « ${name} »`,
  proposeFormat: (name: string) => `S’entraîner d’abord en « ${name} »`,
  proposeWidget: (name: string) => `Au tableau de bord : « ${name} »`,
  proposeAction: (name: string, scope: string) => `Action « ${name} », ${scope}`,
  actionOnSpace: (period: string) => `sur l’espace (${period.toLowerCase()})`,
  actionOnType: (type: string) => `sur les fiches « ${type} »`,
  actionOnEntries: 'sur les fiches de l’espace',
  proposeAutomation: (title: string, effect: string) => `Règle « ${title} » : ${effect}`,
  noField: 'Le titre et le texte seulement.',
  typeName: 'Nom du type',
  unnamedType: 'Type sans nom',
  targetLeftOut: (name: string) =>
    `Le type « ${name} » n’est pas gardé : ce champ ne sera pas créé.`,
  createView: (name: string) => `Créer la vue « ${name} »`,
  viewName: 'Nom de la vue',
  viewLeftOut: (name: string) =>
    `Le type « ${name} » n’est pas gardé : cette vue ne sera pas créée.`,
  coverBy: (label: string) => `couverture : ${label.toLowerCase()}`,
  createSkill: (title: string) => `Créer la compétence « ${title} »`,
  skillTitle: 'Nom de la compétence',
  skillTitleMissing: 'Donne un nom à cette compétence.',
  items: 'Choses à savoir',
  keepItem: (label: string) => `Garder « ${label} »`,
  itemLabel: 'Chose à savoir',
  partOf: (title: string) => `Partie de « ${title} »`,
  after: (titles: readonly string[]) => `Après ${titles.map((title) => `« ${title} »`).join(', ')}`,
  itemCount: (count: number) =>
    count === 0
      ? 'Aucune chose à savoir'
      : count === 1
        ? '1 chose à savoir'
        : `${count} choses à savoir`,
  contents: 'Ce que contient une fiche',
  keep: (name: string) => `Garder « ${name} »`,
  itemName: 'Nom',
  contentsList: (names: readonly string[]) => `Contient : ${names.join(', ')}`,
  between: (min: string, max: string) => `de ${min} à ${max}`,
  atLeast: (min: string) => `${min} au moins`,
  atMost: (max: string) => `${max} au plus`,
  validateAll: 'Tout valider',
  validateSome: (count: number) => `Valider (${count})`,
  creating: 'Création…',
  fixFirst: 'Un nom manque ou se répète : corrige-le, ou décoche sa ligne.',
} as const;

/** What went wrong with the AI during a guided creation, by code of the `api` Worker. */
export const spaceSetupErrors = {
  ai_quota:
    'Quota IA du jour atteint (retour vers 9 h). Commence vide : tu ajouteras tes types de fiches plus tard.',
  rate_limited: 'Trop de demandes à la suite. Réessaie dans une minute, ou commence vide.',
  ai_busy:
    'L’IA est surchargée ou trop lente en ce moment. Réessaie dans quelques minutes, ou commence vide.',
  ai_error: 'L’IA a mal répondu. Réessaie, ou commence vide.',
  network: 'Le serveur ne répond pas. Vérifie ta connexion, puis réessaie, ou commence vide.',
  other: 'L’IA n’a pas pu t’aider cette fois. Réessaie, ou commence vide.',
} as const;

export const spaceColorLabels: Record<SpaceColor, string> = {
  pink: 'Rose',
  orange: 'Orange',
  violet: 'Violet',
  blue: 'Bleu',
  lime: 'Vert',
  teal: 'Turquoise',
  slate: 'Gris',
};
