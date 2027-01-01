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
  progressWithParts: (done: number, total: number) =>
    total === 0
      ? 'Aucune chose à savoir, ni dans ses parties'
      : `${done} sur ${total} ${total === 1 ? 'chose à savoir' : 'choses à savoir'}, avec ses parties`,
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
  itemsDisplay: 'Affichage des choses à savoir',
  asGrid: 'Grille',
  asList: 'Liste',
  gridHint: 'Un clic coche ou décoche. La liste permet de renommer, déplacer ou retirer.',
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
  suggestionWithParts: (name: string, done: number, total: number) =>
    `Suggestion de l’app : ${name} (${done} sur ${total} cochées, avec ses parties).`,
  noSuggestion: 'Sans choses à savoir, l’app ne suggère rien.',
  levelSetOn: (day: string) => `Choisi le ${day}.`,

  // The path and the tree of a space (spec 6.4).
  display: 'Affichage des compétences',
  path: 'Chemin',
  tree: 'Arbre',
  pathLabel: 'Chemin des compétences',
  unit: (index: number, title: string) => `Unité ${index} · ${title}`,
  youAreHere: 'Tu en es là',
  node: (title: string, level: string) => `${title}, ${level}`,
  nodeElsewhere: (title: string, level: string, space: string) =>
    `${title}, ${level}, dans ${space}`,
  treeLabel: 'Arbre des compétences',
  treeLoading: 'Chargement de l’arbre…',
  treeHint:
    'Les flèches pleines vont d’un prérequis à ce qu’il débloque ; les pointillés, d’une compétence à ses parties. Une compétence d’un autre espace apparaît en transparence.',
  treeControls: 'Commandes de l’arbre',
  zoomIn: 'Zoomer',
  zoomOut: 'Dézoomer',
  fitView: 'Tout voir',

  // The links of a skill, in its panel.
  links: 'Liens',

  evidence: 'Preuves',
  evidenceIntro:
    'Les séances qui montrent ton travail sur cette compétence. Le Bibliothécaire les propose quand tu ranges une séance avec l’IA.',
  evidenceNone: 'Aucune preuve pour l’instant.',
  evidenceSession: 'Séance',
  removeEvidence: (title: string) => `Retirer la preuve « ${title} »`,
  seeEvidence: (label: string) => `Voir la preuve de « ${label} »`,
  resourceUntitled: 'Leçon sans titre',
  resourcePage: (name: string, slides: boolean, page: number) =>
    `${name}, ${slides ? 'diapo.' : 'p.'} ${page}`,
  resourceSeen: 'vue',
  linksIntro: 'Prérequis, parties et objectifs : ils dessinent le chemin et l’arbre.',
  groups: {
    requires: 'Demande d’abord',
    unlocks: 'Débloque',
    part_of: 'Fait partie de',
    contains: 'Contient',
    related_to: 'En rapport avec',
    goals: 'Objectifs liés',
  },
  noLinks: 'Aucun lien pour l’instant.',
  elsewhere: (space: string) => `dans ${space}`,
  removeLink: (title: string) => `Retirer le lien avec « ${title} »`,
  linkKind: 'Cette compétence…',
  choices: {
    requires: 'demande d’abord…',
    unlocks: 'débloque…',
    part_of: 'fait partie de…',
    contains: 'contient…',
    goal: 'sert l’objectif…',
  },
  linkTarget: 'Laquelle ?',
  linkTargetGoal: 'Lequel ?',
  choose: 'Choisir…',
  noCandidate: 'Rien à relier pour l’instant.',
  link: 'Relier',
  linking: 'Liaison…',
} as const;

/** Goals (spec 5, 6.9 and P2): optional, for a year or a day if wanted, never an alert. */
export const goalsText = {
  title: 'Objectifs',
  /** Said of a space whose goals are all done. */
  reachedIn: (count: number) =>
    count === 1 ? '1 objectif atteint' : `${count} objectifs atteints`,
  newGoal: 'Nouvel objectif',
  newTitle: 'Nouvel objectif',
  newIntro: 'Ce que tu vises : lire un manga sans aide, jouer Wonderwall en entier…',
  namePlaceholder: 'Lire un manga sans aide',
  status: { open: 'Ouvert', reached: 'Atteint', abandoned: 'Abandonné' },
  target: (day: string) => `Pour le ${day}`,
  forYear: (year: number) => `Pour ${year}`,
  forYearHint: (year: number) => `Il se retrouvera aussi dans le calendrier, à l’année ${year}.`,

  // The goals of a year, in the calendar.
  yearTitle: (year: number) => `Ce que tu aimerais faire en ${year}`,
  yearPast: (year: number) => `Ce que tu voulais faire en ${year}`,
  yearIntro:
    'Une compétence, une envie, une chose à apprendre ou à obtenir : un objectif par ligne, sans date ni rappel. Juste un fil conducteur.',
  reachedCount: (count: number) => (count === 1 ? '1 atteint' : `${count} atteints`),
  isReached: (title: string) => `« ${title} » est atteint`,
  reachedOn: (day: string) => `Atteint ${day}`,
  ofYear: (year: number) => `Objectif de ${year}`,
  goalsOf: (year: number) => `Les objectifs de ${year}`,
  noYear: 'Sans année',
  skill: (title: string, done: number, total: number) => `${title} : ${done} sur ${total}`,
  menu: (title: string) => `Actions pour « ${title} »`,
  putOff: (year: number) => `Passer à ${year}`,
  add: (year: number) => `Ajouter un objectif pour ${year}`,
  addPlaceholder: 'Passer le permis, finir un jeu…',
  addIn: 'Espace de l’objectif ajouté',
  noSpace: 'Sans espace pour l’instant',
  addOne: 'Ajouter',
  addMany: (count: number) => `Ajouter les ${count}`,
  takeUp: (count: number) => `Reprendre un objectif (${count})`,
  takeUpIn: (title: string, year: number) => `Ajouter « ${title} » à ${year}`,
} as const;
