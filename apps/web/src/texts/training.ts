/** Training (spec 6.6): starting it, the exercises one at a time, the review. */
export const trainingText = {
  // Starting, from the panel of a skill.
  start: 'S’entraîner',
  startTitle: 'S’entraîner',
  startIntro: (count: number) =>
    count === 1
      ? 'Lis le caractère et écris sa lecture en romaji. Une seule lecture à tirer de tes choses à savoir.'
      : `Lis chaque caractère et écris sa lecture en romaji. ${count} lectures à tirer de tes choses à savoir, celles que tu n’as pas cochées d’abord.`,
  count: 'Nombre d’exercices',
  countOption: (count: number) => `${count}`,
  begin: 'Commencer',
  starting: 'Préparation…',
  /** The title of a training made without the AI from a skill. */
  title: (skill: string) => `Lecture : ${skill}`,
  /** Why « S'entraîner » is not offered yet for this skill. */
  noKana:
    'Pour l’instant, l’app crée seule des exercices de lecture des kana, à partir des choses à savoir. Les autres entraînements arrivent avec l’IA.',
  local: 'Sans IA',

  // The screen.
  screenLabel: 'Entraînement',
  quit: 'Quitter',
  progress: (done: number, total: number) => `Exercice ${done} sur ${total}`,
  readPrompt: 'Comment se lit ce caractère ?',
  readWordPrompt: 'Comment se lit ce mot ?',
  answerLabel: 'Ta réponse, en romaji',
  check: 'Vérifier',
  skip: 'Je ne sais pas',
  next: 'Continuer',
  seeReview: 'Voir le bilan',
  right: 'Juste !',
  rightOther: (main: string) => `Juste ! On l’écrit aussi « ${main} ».`,
  wrong: (main: string) => `Pas tout à fait : la réponse est « ${main} ».`,
  skipped: (main: string) => `La réponse est « ${main} ».`,
  yourAnswer: (answer: string) => `Ta réponse : « ${answer} »`,
  finishing: 'Calcul du bilan…',
  notFound: 'Cet entraînement est introuvable : il a peut-être été supprimé.',
  inTrash: 'Cet entraînement est dans la corbeille.',

  // The review.
  reviewTitle: 'Bilan',
  score: (points: string, total: number) => `${points} sur ${total}`,
  scoreDetail: (score: number) => `${score} % de réponses justes`,
  sessionCreated: 'La séance est dans ton Journal.',
  openSession: 'Voir la séance',
  proposals: 'À garder',
  proposalsIntro: 'Décoche ce que tu ne veux pas garder.',
  evidence: (skill: string) => `Preuve pour « ${skill} »`,
  evidenceDetail: 'Cet entraînement montre où tu en es.',
  check_item: (label: string) => `Cocher « ${label} »`,
  check_itemDetail: 'Réussi à chaque fois dans cet entraînement.',
  keep: 'Garder',
  keepNone: 'Ne rien garder',
  keeping: 'Enregistrement…',
  kept: 'C’est noté.',
  nothingToKeep: 'Rien à garder cette fois : réessaie quand tu veux.',
  exercises: 'Les exercices',
  results: {
    correct: 'Juste',
    partial: 'Presque',
    wrong: 'Faux',
    skipped: 'Passé',
  },
  backToSpace: 'Retour à l’espace',
  again: 'Recommencer',
  openTraining: 'Ouvrir l’entraînement',
  resume: 'Reprendre l’entraînement',
} as const;
