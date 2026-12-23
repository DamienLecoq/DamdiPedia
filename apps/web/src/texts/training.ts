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
  translation: 'Des phrases à traduire, corrigées par l’IA',
  open: 'Une réponse rédigée, corrigée par l’IA',
  handwriting: 'Sur papier, corrigé sur photo',
  code: 'Du code à écrire, corrigé par l’IA',
  reverse_explanation: 'Expliquer avec tes mots',
};

/** « 2 », « 2 et 5 », « 2, 3 et 5 ». */
export function numberList(numbers: readonly number[]): string {
  if (numbers.length <= 1) return numbers.join('');
  return `${numbers.slice(0, -1).join(', ')} et ${numbers.at(-1)}`;
}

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
  /** A file of exercises of the entry (step 5 lot 4). */
  startIntroFile: (file: string) =>
    `Les exercices de « ${file} », à faire ici. Les réponses viennent de son corrigé s’il en a un, sinon de l’IA.`,
  source: 'Les exercices',
  sourceAi: 'Écrits par l’IA',
  sourceAiHint: 'd’après ta base',
  sourceFile: (file: string) => `Tirés de ${file}`,
  pageCount: (count: number) => (count === 1 ? '1 page' : `${count} pages`),
  pages: 'Quelles pages ? (facultatif)',
  pageFrom: 'De la page',
  pageTo: 'à la page',
  pagesHint: (max: number) => `Sans pages choisies, je lis les ${max} premières.`,
  countAtMost: 'Nombre d’exercices, au plus',
  fileTitle: (file: string) => `Exercices : ${file}`,
  format: 'Format',
  /** The space prefers it (spec 6.6). */
  preferred: 'Format de l’espace',
  difficulty: 'Difficulté',
  request: 'Une demande précise ? (facultatif)',
  requestPlaceholder: 'Des phrases du quotidien, un défi sur les Timelines…',
  generating: 'L’IA prépare tes exercices…',
  count: 'Nombre d’exercices',
  countChallenges: 'Nombre de défis',
  moreFormats: 'Plus de formats',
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
  /** The title of an open exercise, by its format. */
  openPrompts: {
    open: 'Réponds à la question',
    translation: 'Traduis',
    code: 'Écris le code',
    reverse_explanation: 'Explique avec tes mots',
    handwriting: 'Écris à la main',
  },
  yourAnswerLabel: 'Ta réponse',
  validate: 'Valider',
  onPaper: 'Sur papier',
  onPaperHint: 'Tu écris sur une feuille, puis tu la prends en photo à la fin.',
  paperNumber: (number: number) =>
    `Écris ta réponse sur une feuille, avec le numéro ${number} à côté. Tu la prendras en photo à la fin.`,
  written: 'C’est écrit',
  keptForLater: 'Réponse gardée : l’IA la corrigera à la fin.',
  paperKept: 'Réponse sur papier : tu la prendras en photo à la fin.',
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

  // The correction by the AI.
  correctTitle: 'Correction par l’IA',
  correctIntro: (count: number) =>
    count === 1
      ? 'Une réponse à corriger. L’IA la corrige d’un coup.'
      : `${count} réponses à corriger. L’IA les corrige toutes d’un coup.`,
  paperTitle: 'Tes réponses sur papier',
  paperIntro: (numbers: readonly number[]) =>
    numbers.length === 1
      ? `L’exercice ${numbers[0]}. Prends ta feuille en photo, avec le numéro bien lisible.`
      : `Les exercices ${numberList(numbers)}. Prends ta feuille en photo, avec les numéros bien lisibles.`,
  addPhoto: 'Ajouter une photo',
  photoInput: 'Photo de tes réponses sur papier',
  photosMax: (max: number) => `Jusqu’à ${max} photos.`,
  photoAdded: (name: string) => `Photo : ${name}`,
  removePhoto: (name: string) => `Retirer ${name}`,
  photoNeeded: 'Ajoute une photo de ta feuille, ou corrige-toi toi-même.',
  correct: 'Corriger mes réponses',
  sendingPhotos: 'Envoi des photos…',
  correcting: 'L’IA corrige tes réponses…',
  selfCorrect: 'Corriger moi-même',
  selfCorrectIntro: 'Compare ta réponse à celle attendue, puis dis si c’est juste.',
  aiCorrect: 'Laisser l’IA corriger',
  expectedLabel: 'Réponse attendue',
  /** The document of the exercise has no key: the AI wrote the answer. */
  expectedByAi: 'Réponse proposée par l’IA',
  wasItRight: 'C’était juste ?',
  correctionTitle: 'La correction',
  exerciseNumber: (number: number) => `Exercice ${number}`,
  readOnPhoto: (text: string) => `Lu sur ta photo : « ${text} »`,
  onPaperAnswer: 'Ta réponse sur papier',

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
  backToEntry: 'Retour à la fiche',
  again: 'Recommencer',
  openTraining: 'Ouvrir l’entraînement',
  resume: 'Reprendre l’entraînement',
} as const;
