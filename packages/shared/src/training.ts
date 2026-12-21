/**
 * Training (spec 6.6, 8.10): what the app, the Worker and the tests share.
 *
 * Step 5, lot 1 generates and corrects without the AI the exercises it can: the reading of kana
 * (katakana or hiragana → romaji), taken from the things to know of a skill.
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

/** An exercise to store, as the app or the Worker builds it. */
export interface NewTrainingItem {
  kind: ExerciseKind;
  /** What is shown: { text } for a reading. */
  prompt: { text: string; [key: string]: unknown };
  /** What is expected, never shown before the answer: { answers } for a reading. */
  expected: { answers?: string[]; [key: string]: unknown };
  rubric?: string | null;
  /** The things to know aimed at (ids of skill_items). */
  targets: string[];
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
