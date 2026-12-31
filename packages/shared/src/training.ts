import { z } from 'zod';

/**
 * Training (spec 6.6, 8.10): what the app, the Worker and the tests share.
 *
 * Step 5, lot 1 generates and corrects without the AI the exercises it can: the reading of kana
 * (katakana or hiragana → romaji), taken from the things to know of a skill. Lot 2 has the AI write
 * multiple choice questions and flashcards (corrected without the AI) and practical challenges
 * (self-assessed). Lot 3 has it write open exercises too (translations, open questions, code,
 * explanations in one's own words, writing by hand), answered by keyboard or on paper, and
 * corrected by the AI all together at the end, photos of the paper included. Lot 4 takes the
 * exercises of a PDF of exercises instead, with the answers of its key when it has one.
 */

/** The forms of an exercise (spec 5, 10.1). */
export const EXERCISE_KINDS = [
  'open',
  'mcq',
  'flashcard',
  'translation',
  'recognition',
  'handwriting',
  'code',
  'reverse_explanation',
  'practical',
] as const;
export type ExerciseKind = (typeof EXERCISE_KINDS)[number];

/** How an exercise went: `skipped` when the person gave up on it or stopped before. */
export const TRAINING_RESULTS = ['correct', 'partial', 'wrong', 'skipped'] as const;
export type TrainingResult = (typeof TRAINING_RESULTS)[number];

/** How many exercises a training may hold. */
export const TRAINING_MAX_ITEMS = 50;

/** The choices of length offered for a training without the AI. */
export const TRAINING_COUNTS = [5, 10, 20] as const;

// Kana → romaji ----------------------------------------------------------------------------------

/**
 * The readings of each hiragana, the Hepburn one first, then the others the person may type
 * (Kunrei: « si », « tu »…). Katakana read the same, 0x60 further in Unicode.
 */
// prettier-ignore
const HIRAGANA: Record<string, readonly string[]> = {
  あ: ['a'], い: ['i'], う: ['u'], え: ['e'], お: ['o'],
  か: ['ka'], き: ['ki'], く: ['ku'], け: ['ke'], こ: ['ko'],
  さ: ['sa'], し: ['shi', 'si'], す: ['su'], せ: ['se'], そ: ['so'],
  た: ['ta'], ち: ['chi', 'ti'], つ: ['tsu', 'tu'], て: ['te'], と: ['to'],
  な: ['na'], に: ['ni'], ぬ: ['nu'], ね: ['ne'], の: ['no'],
  は: ['ha'], ひ: ['hi'], ふ: ['fu', 'hu'], へ: ['he'], ほ: ['ho'],
  ま: ['ma'], み: ['mi'], む: ['mu'], め: ['me'], も: ['mo'],
  や: ['ya'], ゆ: ['yu'], よ: ['yo'],
  ら: ['ra'], り: ['ri'], る: ['ru'], れ: ['re'], ろ: ['ro'],
  わ: ['wa'], ゐ: ['wi', 'i'], ゑ: ['we', 'e'], を: ['wo', 'o'], ん: ['n', 'nn'],
  が: ['ga'], ぎ: ['gi'], ぐ: ['gu'], げ: ['ge'], ご: ['go'],
  ざ: ['za'], じ: ['ji', 'zi'], ず: ['zu'], ぜ: ['ze'], ぞ: ['zo'],
  だ: ['da'], ぢ: ['ji', 'di', 'zi'], づ: ['zu', 'du'], で: ['de'], ど: ['do'],
  ば: ['ba'], び: ['bi'], ぶ: ['bu'], べ: ['be'], ぼ: ['bo'],
  ぱ: ['pa'], ぴ: ['pi'], ぷ: ['pu'], ぺ: ['pe'], ぽ: ['po'],
  ゔ: ['vu'],
  ぁ: ['a'], ぃ: ['i'], ぅ: ['u'], ぇ: ['e'], ぉ: ['o'],
  ゃ: ['ya'], ゅ: ['yu'], ょ: ['yo'], ゎ: ['wa'],
};

/** Small kana that join the one before: ゃ ゅ ょ (きゃ), and the small vowels (ファ, ティ). */
const SMALL_Y: Record<string, string> = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
const SMALL_VOWEL: Record<string, string> = { ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' };
const SMALL_TSU = 'っ';
const LONG_MARK = 'ー';
const VOWELS = new Set(['a', 'i', 'u', 'e', 'o']);
/** Readings kept for one written form: past that, the rarest spellings are left out. */
const MAX_READINGS = 64;

/** A katakana as the hiragana that reads the same; any other character as it is. */
function toHiragana(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  return code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : char;
}

/** Is it a kana (hiragana, katakana or the long mark ー)? */
export function isKana(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x3041 && code <= 0x3096) || (code >= 0x30a1 && code <= 0x30fa) || code === 0x30fc
  );
}

/** The readings of one sound written with a kana and the small one after it, if any. */
function joinSmall(readings: readonly string[], small: string): string[] {
  const yVowel = SMALL_Y[small];
  if (yVowel !== undefined) {
    // き + ゃ → kya ; し + ゃ → sha, sya ; ち + ゃ → cha, tya, cya ; じ + ゃ → ja, zya, jya.
    return readings.flatMap((reading) => {
      if (!reading.endsWith('i') || reading.length < 2) return [];
      const stem = reading.slice(0, -1);
      if (stem === 'sh' || stem === 'ch' || stem === 'j') {
        return [
          stem + yVowel,
          ...(stem === 'ch' ? ['cy' + yVowel] : stem === 'j' ? ['jy' + yVowel] : []),
        ];
      }
      return [stem + 'y' + yVowel];
    });
  }
  const vowel = SMALL_VOWEL[small];
  if (vowel === undefined) return [];
  // The first reading only: フ + ァ is « fa », never « ha ».
  const first = readings[0] ?? '';
  if (first === 'u') return ['w' + vowel]; // ウィ → wi
  if (vowel === 'e' && (first === 'shi' || first === 'chi' || first === 'ji')) {
    return [first.slice(0, -1) + 'e']; // シェ → she
  }
  if (first === 'i' && vowel === 'e') return ['ye']; // イェ
  return VOWELS.has(first.at(-1) ?? '') ? [first.slice(0, -1) + vowel] : [];
}

/**
 * The readings in romaji of a word written in kana, the Hepburn one first (« シャツ » → shatsu,
 * syatu…). Null when it holds anything else than kana, or cannot be read on its own.
 */
export function kanaReadings(word: string): string[] | null {
  const chars = [...word].map(toHiragana);
  if (chars.length === 0 || !chars.every(isKana)) return null;
  let readings: string[] = [''];
  let doubleNext = false;
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index] ?? '';
    if (char === SMALL_TSU || char === 'ッ') {
      doubleNext = true;
      continue;
    }
    if (char === LONG_MARK) {
      // The vowel before, once more: コーヒー → koohii.
      readings = readings.flatMap((reading) => {
        const last = reading.at(-1) ?? '';
        return VOWELS.has(last) ? [reading + last] : [];
      });
      if (readings.length === 0) return null;
      continue;
    }
    const base = HIRAGANA[char];
    if (base === undefined) return null;
    let sound = [...base];
    const next = chars[index + 1] ?? '';
    if (next in SMALL_Y || next in SMALL_VOWEL) {
      const joined = joinSmall(base, next);
      if (joined.length > 0) {
        sound = joined;
        index += 1;
      }
    }
    // おう, こう… : the long o may be typed « ou » or « oo », or with a macron (ō → oo).
    if (char === 'う' && readings.some((reading) => reading.endsWith('o'))) sound = ['u', 'o'];
    if (doubleNext) {
      doubleNext = false;
      sound = sound.flatMap((reading) => {
        const first = reading[0] ?? '';
        if (VOWELS.has(first)) return [reading];
        if (reading.startsWith('ch')) return ['t' + reading, 'c' + reading];
        return [first + reading];
      });
    }
    const joined: string[] = [];
    for (const reading of readings) for (const part of sound) joined.push(reading + part);
    readings = [...new Set(joined)].slice(0, MAX_READINGS);
  }
  // A small っ at the end (「あっ」) stops the word: it adds nothing to type.
  return readings[0] === '' ? null : readings;
}

// prettier-ignore
const MACRONS: Record<string, string> = { ā: 'aa', ī: 'ii', ū: 'uu', ē: 'ee', ō: 'oo', â: 'aa', î: 'ii', û: 'uu', ê: 'ee', ô: 'oo' };

/**
 * An answer in romaji as compared: lowercase, without spaces, hyphens nor apostrophes (« n' »),
 * the long vowels with a macron written twice (ō → oo).
 */
export function normalizeRomaji(answer: string): string {
  return [...answer.normalize('NFC').toLowerCase().trim()]
    .map((char) => MACRONS[char] ?? char)
    .join('')
    .replace(/[\s'’\-‐_.]/g, '');
}

/** Is this answer one of the readings expected? */
export function isRightReading(answer: string, readings: readonly string[]): boolean {
  const typed = normalizeRomaji(answer);
  return typed !== '' && readings.some((reading) => normalizeRomaji(reading) === typed);
}

/** Separators between the kana of a thing to know: « ア イ ウ », « ア / a », « か、き ». */
const SEPARATORS = /[\s,，、;；/／|｜・()（）[\]［］=＝:：→\->«»"“”'‘’]+/u;

/** The words in kana of a thing to know, each once: « ア (a) » → [ア], « か き く » → [か, き, く]. */
export function kanaWords(label: string): string[] {
  const words = label
    .split(SEPARATORS)
    .map((word) => word.trim())
    .filter((word) => word !== '' && kanaReadings(word) !== null);
  return [...new Set(words)];
}

// A training without the AI ---------------------------------------------------------------------

/**
 * A notion of the base an exercise rests on (spec 8.10, citations): an entry, and where in it, a
 * page of one of its files or a moment of its recording.
 */
export const trainingCitationSchema = z.object({
  entry_id: z.uuid(),
  /** « Leçon 3 : les particules, 2:15 », « cours.pdf, p. 4 ». */
  label: z.string().min(1).max(300),
  file_id: z.uuid().nullable().optional(),
  page: z.number().int().min(1).nullable().optional(),
  /** The transcript the moment is in; the trainings made before 2027 do not name it. */
  transcript_id: z.uuid().nullable().optional(),
  start_s: z.number().min(0).nullable().optional(),
});
export type TrainingCitation = z.infer<typeof trainingCitationSchema>;

/**
 * What an exercise shows (spec 8.10): its text, the choices of a multiple choice question, and
 * `general` when it comes from general knowledge rather than the base (spec 8.3, base_general).
 */
export interface TrainingPrompt {
  text: string;
  choices?: string[];
  general?: boolean;
  /** Its number in the document it comes from: « Exercice 2 b ». */
  label?: string;
  [key: string]: unknown;
}

/**
 * What is expected, never shown before the answer: the readings of a word in kana (`answers`),
 * the place of the right choice (`choice`, from 0), the back of a flashcard or what a challenge
 * done looks like (`answer`), and why (`explanation`).
 */
export interface TrainingExpected {
  answers?: string[];
  choice?: number;
  answer?: string;
  explanation?: string;
  /** Where the answer of an exercise taken from a document comes from: its key, or the AI. */
  answer_source?: AnswerSource;
  [key: string]: unknown;
}

/** An exercise to store, as the app or the Worker builds it. */
export interface NewTrainingItem {
  kind: ExerciseKind;
  prompt: TrainingPrompt;
  expected: TrainingExpected;
  rubric?: string | null;
  /** The things to know aimed at (ids of skill_items). */
  targets: string[];
  citations?: TrainingCitation[];
}

/** A thing to know, as the reading exercises are drawn from it. */
export interface KanaSource {
  id: string;
  label: string;
  done: boolean;
}

/** How many reading exercises the things to know of a skill can give: one per word in kana. */
export function kanaWordCount(items: readonly KanaSource[]): number {
  return new Set(items.flatMap((item) => kanaWords(item.label))).size;
}

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other] as T, copy[index] as T];
  }
  return copy;
}

/**
 * Reading exercises from the things to know of a skill (spec 6.6, A7: « 10 katakana à
 * reconnaître »): one per word in kana, those not checked first, at most `count`, in a random
 * order.
 */
export function kanaExercises(
  items: readonly KanaSource[],
  count: number,
  random: () => number = Math.random,
): NewTrainingItem[] {
  const seen = new Set<string>();
  const words: Array<{ word: string; itemId: string; done: boolean }> = [];
  for (const item of items) {
    for (const word of kanaWords(item.label)) {
      if (seen.has(word)) continue;
      seen.add(word);
      words.push({ word, itemId: item.id, done: item.done });
    }
  }
  const open = shuffled(
    words.filter((word) => !word.done),
    random,
  );
  const done = shuffled(
    words.filter((word) => word.done),
    random,
  );
  const chosen = shuffled([...open, ...done].slice(0, Math.max(0, count)), random);
  return chosen.map(({ word, itemId }) => ({
    kind: 'recognition',
    prompt: { text: word },
    expected: { answers: kanaReadings(word) ?? [] },
    targets: [itemId],
  }));
}

// Tally --------------------------------------------------------------------------------------------

/** The points of an exercise: 1 when right, ½ when partly right. */
export function resultPoints(result: TrainingResult | null): number {
  if (result === 'correct') return 1;
  if (result === 'partial') return 0.5;
  return 0;
}

/** The score of a training, in percent, as finish_training stores it. */
export function trainingScore(results: ReadonlyArray<TrainingResult | null>): number {
  if (results.length === 0) return 0;
  const points = results.reduce((sum, result) => sum + resultPoints(result), 0);
  return Math.round((100 * points) / results.length);
}

/** The points of a training written in French: « 8 », « 7,5 ». */
export function formatPoints(results: ReadonlyArray<TrainingResult | null>): string {
  const points = results.reduce((sum, result) => sum + resultPoints(result), 0);
  return String(points).replace('.', ',');
}

// A training written by the AI (step 5, lot 2) ---------------------------------------------------

/**
 * The exercises whose answers the AI corrects (spec 8.10): written by keyboard or on paper, then
 * corrected all together at the end, in one call.
 */
export const AI_CORRECTED_KINDS = [
  'open',
  'translation',
  'code',
  'reverse_explanation',
  'handwriting',
] as const;
export type AiCorrectedKind = (typeof AI_CORRECTED_KINDS)[number];

export function isAiCorrected(kind: string): kind is AiCorrectedKind {
  return (AI_CORRECTED_KINDS as readonly string[]).includes(kind);
}

/**
 * The formats the AI writes: multiple choice questions and flashcards, corrected without the AI,
 * practical challenges, self-assessed, and the open exercises, corrected by the AI.
 */
export const AI_TRAINING_KINDS = ['mcq', 'flashcard', 'practical', ...AI_CORRECTED_KINDS] as const;
export type AiTrainingKind = (typeof AI_TRAINING_KINDS)[number];

/** The formats a training can take: the reading of kana, made without the AI, and those. */
export const READY_TRAINING_KINDS = ['recognition', ...AI_TRAINING_KINDS] as const;
export type ReadyTrainingKind = (typeof READY_TRAINING_KINDS)[number];

export function isReadyKind(kind: string): kind is ReadyTrainingKind {
  return (READY_TRAINING_KINDS as readonly string[]).includes(kind);
}

export const TRAINING_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type TrainingDifficulty = (typeof TRAINING_DIFFICULTIES)[number];

/**
 * The difficulty that suits a level of skill (spec 6.6: « adaptée par défaut au niveau de la
 * compétence »): easy up to Découverte, medium at En cours, hard from À l’aise.
 */
export function difficultyOfLevel(level: number): TrainingDifficulty {
  if (level <= 1) return 'easy';
  return level === 2 ? 'medium' : 'hard';
}

/** What a training may use (spec 8.3): the base only, or general knowledge too, labelled. */
export const TRAINING_KNOWLEDGE = ['base', 'base_general'] as const;
export type TrainingKnowledge = (typeof TRAINING_KNOWLEDGE)[number];

/** The lengths offered for each format: a challenge takes long, a question a few seconds. */
export const AI_TRAINING_COUNTS: Record<AiTrainingKind, readonly number[]> = {
  mcq: [5, 10, 20],
  flashcard: [5, 10, 20],
  practical: [1, 2, 3],
  open: [3, 5, 10],
  translation: [5, 10, 20],
  code: [1, 2, 3],
  reverse_explanation: [1, 3, 5],
  handwriting: [5, 10, 20],
};

/** Where the answer of an exercise taken from a document comes from. */
export const ANSWER_SOURCES = ['document', 'ai'] as const;
export type AnswerSource = (typeof ANSWER_SOURCES)[number];

/**
 * The forms an exercise taken from a document may take (step 5 lot 4): what can be answered on
 * the screen or on paper; a challenge or a card is never in a sheet of exercises.
 */
export const EXTRACTED_KINDS = [
  'mcq',
  'open',
  'translation',
  'code',
  'reverse_explanation',
  'handwriting',
] as const;
export type ExtractedKind = (typeof EXTRACTED_KINDS)[number];

/** Pages of a document read for its exercises, at most. */
export const EXTRACT_PAGES_MAX = 40;

/** The longest free request (« un défi Blueprints sur les Timelines »). */
export const TRAINING_REQUEST_MAX = 300;
/** Bounds of what the AI writes. */
export const TRAINING_LIMITS = {
  title: 120,
  prompt: 1000,
  choice: 200,
  choices: 5,
  answer: 1000,
  explanation: 500,
  rubric: 1000,
} as const;

/**
 * « S'entraîner » with the AI (spec 6.6): on a skill (maybe a thing to know of it first, from the
 * next step) or an entry, in a format, so many exercises, a difficulty, and maybe a free request.
 */
export const trainingGenerateRequestSchema = z
  .object({
    space_id: z.uuid(),
    skill_id: z.uuid().nullable(),
    entry_id: z.uuid().nullable(),
    /** A thing to know of the skill to aim at first. */
    item_id: z.uuid().nullable(),
    format: z.enum(AI_TRAINING_KINDS),
    count: z.number().int().min(1).max(20),
    difficulty: z.enum(TRAINING_DIFFICULTIES),
    request: z.string().trim().max(TRAINING_REQUEST_MAX).nullable(),
    /**
     * A file of the entry (a PDF of exercises, step 5 lot 4): its exercises are taken rather than
     * written, maybe from one page to another. The format is then the AI's, exercise by exercise.
     */
    file_id: z.uuid().nullable().optional(),
    page_from: z.number().int().min(1).nullable().optional(),
    page_to: z.number().int().min(1).nullable().optional(),
    /** The user's local date and time, with its offset. */
    now: z.iso.datetime({ offset: true }),
  })
  .refine((request) => request.skill_id !== null || request.entry_id !== null, {
    message: 'A training aims at a skill or an entry',
  })
  .refine((request) => !request.file_id || request.entry_id !== null, {
    message: 'The exercises of a file are those of an entry',
  })
  .refine(
    (request) => !request.page_from || !request.page_to || request.page_from <= request.page_to,
    { message: 'The pages go from the first to the last' },
  );
export type TrainingGenerateRequest = z.infer<typeof trainingGenerateRequestSchema>;

/**
 * What the AI answers. The things to know (« i1 ») and the notions of the base (« s1 ») are named
 * by short references, never by id. The Worker checks it before the app sees it.
 */
export const trainingAnswerSchema = z.object({
  title: z
    .string()
    .describe('Le titre de l’entraînement, court : « Les particules は et が », « Em7 → G ».'),
  exercises: z.array(
    z.object({
      prompt: z
        .string()
        .describe(
          'QCM : la question. Flashcard : le recto, une question ou un mot. Défi : ce qu’il faut faire, concret et mesurable.',
        ),
      choices: z
        .array(z.string())
        .describe('QCM : 3 ou 4 choix courts, un seul juste. Sinon une liste vide.'),
      answer: z
        .string()
        .describe(
          'QCM : le texte exact du bon choix. Flashcard : le verso. Défi : à quoi on voit qu’il est réussi. Exercice ouvert : une réponse modèle.',
        ),
      rubric: z
        .string()
        .describe(
          'Exercice ouvert : ce qui compte pour que la réponse soit juste, ce qui la rend presque juste, les variantes acceptées. Sinon une chaîne vide.',
        ),
      explanation: z
        .string()
        .describe(
          'Une phrase courte montrée après la réponse, comme le format la demande ; sinon une chaîne vide.',
        ),
      targets: z
        .array(z.string())
        .describe('Les références des choses à savoir travaillées (i1, i2…), souvent une.'),
      sources: z
        .array(z.string())
        .describe('Les références des passages de sa base sur lesquels l’exercice s’appuie (s1…).'),
      general: z
        .boolean()
        .describe('true si l’exercice vient de ta connaissance générale et non de sa base.'),
    }),
  ),
});
export type TrainingAnswer = z.infer<typeof trainingAnswerSchema>;

/**
 * What the AI answers when it takes the exercises of a document: each in the document's words,
 * with its number, its page, its form, and the answer of the key when there is one.
 */
export const trainingExtractAnswerSchema = z.object({
  title: z.string().describe('Le titre de l’entraînement, court : « Fiche 3 : les particules ».'),
  exercises: z.array(
    z.object({
      label: z.string().describe('Son numéro dans le document : « Exercice 2 b », « Q3 ».'),
      page: z.number().int().describe('La page où il se trouve (le numéro donné avant la page).'),
      kind: z
        .enum(EXTRACTED_KINDS)
        .describe(
          'mcq : le document donne des choix. translation : traduire. handwriting : écrire des caractères à la main. code : écrire du code. reverse_explanation : expliquer une notion. open : le reste (question, phrase à compléter, à relier…).',
        ),
      prompt: z
        .string()
        .describe('La consigne et la question, comme le document les écrit ; sans les choix.'),
      choices: z.array(z.string()).describe('QCM : les choix, recopiés. Sinon une liste vide.'),
      answer: z
        .string()
        .describe(
          'La réponse du corrigé du document, s’il y en a un ; sinon la réponse juste, écrite par toi. QCM : le texte exact du bon choix.',
        ),
      from_key: z.boolean().describe('true si la réponse vient du corrigé du document.'),
      rubric: z
        .string()
        .describe(
          'Ce qui compte pour juger la réponse, et les variantes acceptées. Peut être vide.',
        ),
      explanation: z
        .string()
        .describe('Une phrase courte montrée après la réponse. Peut être vide.'),
      targets: z
        .array(z.string())
        .describe('Les références des choses à savoir travaillées (i1, i2…), souvent une.'),
    }),
  ),
});
export type TrainingExtractAnswer = z.infer<typeof trainingExtractAnswerSchema>;

export const newTrainingItemSchema = z.object({
  kind: z.enum(EXERCISE_KINDS),
  prompt: z.looseObject({
    text: z.string(),
    choices: z.array(z.string()).optional(),
    general: z.boolean().optional(),
    label: z.string().optional(),
  }),
  expected: z.looseObject({
    answers: z.array(z.string()).optional(),
    choice: z.number().int().min(0).optional(),
    answer: z.string().optional(),
    explanation: z.string().optional(),
    answer_source: z.enum(ANSWER_SOURCES).optional(),
  }),
  rubric: z.string().nullable().optional(),
  targets: z.array(z.uuid()),
  citations: z.array(trainingCitationSchema).optional(),
});

/** A training written by the AI, as the app starts it: nothing is stored before. */
export const trainingGenerateResponseSchema = z.object({
  title: z.string().min(1),
  knowledge: z.enum(TRAINING_KNOWLEDGE),
  items: z.array(newTrainingItemSchema).min(1).max(TRAINING_MAX_ITEMS),
});
export type TrainingGenerateResponse = z.infer<typeof trainingGenerateResponseSchema>;

/** How a challenge went, as the person says it (spec 6.6: Réussi, Presque, Pas encore). */
export const SELF_ASSESSMENTS = ['correct', 'partial', 'wrong'] as const;
export type SelfAssessment = (typeof SELF_ASSESSMENTS)[number];

// The correction by the AI (step 5, lot 3) ------------------------------------------------------

/** Photos of the answers written on paper, at most, for one correction, and their size. */
export const TRAINING_PHOTOS_MAX = 5;
export const TRAINING_PHOTO_BYTES = 5 * 1024 * 1024;
/** The images the AI reads. */
export const TRAINING_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** Bounds of what the correction keeps. */
export const CORRECTION_LIMITS = { feedback: 500, read: 1000 } as const;

/**
 * « Corriger mes réponses » (spec 8.10): the answers of a training waiting for the AI, with the
 * photos of those written on paper (files of the training).
 */
export const trainingCorrectRequestSchema = z.object({
  training_id: z.uuid(),
  photo_ids: z.array(z.uuid()).max(TRAINING_PHOTOS_MAX),
});
export type TrainingCorrectRequest = z.infer<typeof trainingCorrectRequestSchema>;

/**
 * What the AI answers: for each exercise (« e3 »), how it went, a short feedback, what it read on
 * the photos and on which one. The Worker checks it before the app sees it.
 */
export const correctionAnswerSchema = z.object({
  corrections: z.array(
    z.object({
      exercise: z.string().describe('La référence de l’exercice : e1, e2…'),
      result: z
        .enum(['correct', 'partial', 'wrong', 'not_found'])
        .describe(
          'correct : juste. partial : presque (une petite erreur). wrong : faux. not_found : sa réponse sur papier est introuvable ou illisible sur les photos.',
        ),
      feedback: z
        .string()
        .describe(
          'Un retour court (une ou deux phrases), en la tutoyant : ce qui est juste, l’erreur et la bonne forme, la notion à revoir.',
        ),
      read: z
        .string()
        .describe(
          'Réponse sur papier : ce que tu lis sur la photo, tel qu’elle l’a écrit, fautes comprises. Sinon une chaîne vide.',
        ),
      photo: z
        .number()
        .int()
        .describe('Réponse sur papier : le numéro de la photo où tu l’as lue (1, 2…). Sinon 0.'),
    }),
  ),
});
export type CorrectionAnswer = z.infer<typeof correctionAnswerSchema>;

/** The correction of one exercise, as the app stores it (correct_training). */
export const itemCorrectionSchema = z.object({
  item_id: z.uuid(),
  result: z.enum(TRAINING_RESULTS),
  feedback: z.string().max(CORRECTION_LIMITS.feedback).nullable(),
  /** What the AI read on the photo. */
  read: z.string().max(CORRECTION_LIMITS.read).nullable(),
  /** The photo it was read on. */
  file_id: z.uuid().nullable(),
});
export type ItemCorrection = z.infer<typeof itemCorrectionSchema>;

export const trainingCorrectResponseSchema = z.object({
  corrections: z.array(itemCorrectionSchema),
});
export type TrainingCorrectResponse = z.infer<typeof trainingCorrectResponseSchema>;

/**
 * A typed answer compared to the one expected, without the AI: the same words, case, spaces and
 * punctuation aside (« Watashi wa gakusei desu. » = « watashi wa gakusei desu »).
 */
export function sameWrittenAnswer(answer: string, expected: string): boolean {
  const flat = (text: string) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{P}\p{S}\s]+/gu, ' ')
      .trim();
  const typed = flat(answer);
  return typed !== '' && typed === flat(expected);
}
