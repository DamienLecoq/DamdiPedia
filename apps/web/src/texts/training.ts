import type { ExerciseKind, TrainingDifficulty } from '@damdipedia/shared';

/** The formats of exercise (spec 5), as the screens name them. */
export const formatNames: Record<ExerciseKind, string> = {
  recognition: 'Reconnaissance',
  mcq: 'QCM',
  flashcard: 'Flashcards',
  practical: 'Défi pratique',
  translation: 'Traduction',
  open: 'Question ouverte',
  handwriting: 'Écriture manuscrite',
  code: 'Code',
  reverse_explanation: 'Explication inverse',
};

/** What each format is, in a few words. */
export const formatHints: Record<ExerciseKind, string> = {
  recognition: 'Lire des kana, sans IA',
  mcq: 'Une question, un choix juste',
  flashcard: 'Recto, verso : tu dis si tu savais',
  practical: 'À faire pour de vrai, puis tu dis si c’est réussi',
  translation: 'Des phrases à traduire',
  open: 'Une réponse rédigée',
  handwriting: 'À la main, corrigé sur photo',
  code: 'Du code à écrire',
  reverse_explanation: 'Expliquer avec tes mots',
};

export const difficultyNames: Record<TrainingDifficulty, string> = {
  easy: 'Facile',
  medium: 'Moyen',
  hard: 'Difficile',
};

/** Training (spec 6.6): starting it, the exercises one at a time, the review. */
export const trainingText = {
  // Starting, from the panel of a skill.
  start: 'S’entraîner',
  startOn: (label: string) => `S’entraîner sur « ${label} »`,
  startTitle: 'S’entraîner',
  startIntro: (count: number) =>
    count === 1
      ? 'Lis le caractère et écris sa lecture en romaji. Une seule lecture à tirer de tes choses à savoir.'
      : `Lis chaque caractère et écris sa lecture en romaji. ${count} lectures à tirer de tes choses à savoir, celles que tu n’as pas cochées d’abord.`,
  /** The intro of the dialog when the AI writes the training. */
  startIntroAi: (target: string) =>
    `Sur « ${target} ». L’IA prépare les exercices à partir de ta base.`,
  format: 'Format',
  /** The space prefers it (spec 6.6). */
  preferred: 'Format de l’espace',
  difficulty: 'Difficulté',
  request: 'Une demande précise ? (facultatif)',
  requestPlaceholder: 'Des phrases du quotidien, un défi sur les Timelines…',
  generating: 'L’IA prépare tes exercices…',
  count: 'Nombre d’exercices',
  countChallenges: 'Nombre de défis',
  countOption: (count: number) => `${count}`,
  begin: 'Commencer',
  starting: 'Préparation…',
  /** The title of a training made without the AI from a skill. */
  title: (skill: string) => `Lecture : ${skill}`,
  local: 'Sans IA',
  /** Labels what comes from general knowledge (spec 8.3). */
  general: 'Connaissance générale',
  generalHint:
    'Ces exercices s’appuient aussi sur des connaissances générales, pas seulement sur ta base.',
  /** The title when the AI gave none. */
  aiTitle: (format: string, target: string) => `${format} : ${target}`,

  // The screen.
  screenLabel: 'Entraînement',
  quit: 'Quitter',
  progress: (done: number, total: number) => `Exercice ${done} sur ${total}`,
  mcqPrompt: 'Choisis la bonne réponse',
  choices: 'Les choix',
  flashcardPrompt: 'Tu t’en souviens ?',
  showBack: 'Voir la réponse',
  back: 'Réponse',
  selfAssess: 'Tu savais ?',
  knew: 'Je savais',
  almost: 'Presque',
  didNotKnow: 'Pas encore',
  challengePrompt: 'Ton défi',
  successLooksLike: 'Réussi quand',
  challengeNote: 'Une note (facultatif)',
  challengeNotePlaceholder: 'Ce qui a marché, ce qui coince…',
  challengeLink: 'Un lien (facultatif)',
  challengeShot: 'Une capture d’écran (facultatif)',
  addShot: 'Joindre une capture',
  shotAdded: (name: string) => `Capture jointe : ${name}`,
  removeShot: 'Retirer la capture',
  howDidItGo: 'Comment ça s’est passé ?',
  succeeded: 'Réussi',
  notYet: 'Pas encore',
  selfResult: {
    correct: 'Réussi',
    partial: 'Presque',
    wrong: 'Pas encore',
  },
  seenIn: 'Vu dans',
  rightChoice: (choice: string) => `Juste ! « ${choice} »`,
  wrongChoice: (choice: string) => `Pas tout à fait : la bonne réponse est « ${choice} ».`,
  skippedChoice: (choice: string) => `La bonne réponse est « ${choice} ».`,
  yourChoice: (choice: string) => `Ton choix : « ${choice} »`,
  noted: 'C’est noté.',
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
