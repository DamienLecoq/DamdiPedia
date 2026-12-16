/** Skills of a space and their panel (spec 6.4). The level names are in @damdipedia/shared. */
export const skillsText = {
  title: 'Compétences',
  intro:
    'Une compétence regroupe les choses à savoir d’un sujet, à cocher au fil des séances. Son niveau, c’est toi qui le choisis.',
  none: 'Aucune compétence ici pour l’instant.',
  newSkill: 'Nouvelle compétence',
  newTitle: 'Nouvelle compétence',
  newIntro: 'Un sujet que tu veux suivre : Hiragana, Changements d’accords, Blueprints…',
  name: 'Nom',
  namePlaceholder: 'Hiragana',
  create: 'Créer',
  creating: 'Création…',

  progress: (done: number, total: number) =>
    total === 0
      ? 'Aucune chose à savoir'
      : `${done} sur ${total} ${total === 1 ? 'chose à savoir' : 'choses à savoir'}`,
  progressLabel: (done: number, total: number) =>
    `${done} ${done <= 1 ? 'cochée' : 'cochées'} sur ${total}`,

  panel: 'Compétence',
  close: 'Fermer la compétence',
  openEntry: 'Ouvrir la fiche',
  notFound: 'Cette compétence n’existe pas, ou plus.',

  items: 'Choses à savoir',
  noItems: 'Ajoute ce qu’il y a à savoir, une chose à la fois : un caractère, une règle, un geste…',
  addItem: 'Ajouter une chose à savoir',
  addItemPlaceholder: 'Une chose à savoir',
  add: 'Ajouter',
  itemMenu: (label: string) => `Actions pour « ${label} »`,
  rename: 'Renommer',
  renameLabel: (label: string) => `Nouveau nom de « ${label} »`,
  moveUp: 'Monter',
  moveDown: 'Descendre',
  remove: 'Supprimer',

  level: 'Niveau',
  levelIntro: 'L’app suggère, tu décides.',
  suggestion: (name: string, done: number, total: number) =>
    `Suggestion de l’app : ${name} (${done} sur ${total} cochées).`,
  suggestionNoEvidence:
    'Pour « Maîtrisé », il faut aussi une preuve : une séance liée à la compétence.',
  takeSuggestion: (name: string) => `Choisir « ${name} »`,
  noSuggestion: 'Sans choses à savoir, l’app ne suggère rien.',
  levelSetOn: (day: string) => `Choisi le ${day}.`,
} as const;
