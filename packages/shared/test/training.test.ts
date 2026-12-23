import { describe, expect, it } from 'vitest';
import {
  difficultyOfLevel,
  formatPoints,
  isAiCorrected,
  isRightReading,
  kanaExercises,
  kanaReadings,
  kanaWordCount,
  kanaWords,
  normalizeRomaji,
  sameWrittenAnswer,
  trainingCorrectRequestSchema,
  trainingGenerateRequestSchema,
  trainingScore,
} from '../src/training';

describe('kanaReadings', () => {
  it('reads katakana and hiragana alike, the Hepburn reading first', () => {
    expect(kanaReadings('ア')).toEqual(['a']);
    expect(kanaReadings('シ')).toEqual(['shi', 'si']);
    expect(kanaReadings('つ')).toEqual(['tsu', 'tu']);
    expect(kanaReadings('ン')).toEqual(['n', 'nn']);
    expect(kanaReadings('ヲ')).toEqual(['wo', 'o']);
  });

  it('joins the small kana to the one before', () => {
    expect(kanaReadings('キャ')).toEqual(['kya']);
    expect(kanaReadings('しゃ')).toEqual(['sha', 'sya']);
    expect(kanaReadings('チョ')).toEqual(['cho', 'cyo', 'tyo']);
    expect(kanaReadings('じゅ')).toEqual(['ju', 'jyu', 'zyu']);
    expect(kanaReadings('ファ')).toEqual(['fa']);
    expect(kanaReadings('ティ')).toEqual(['ti']);
    expect(kanaReadings('ウィ')).toEqual(['wi']);
    expect(kanaReadings('シェ')).toEqual(['she']);
  });

  it('doubles after a small tsu and lengthens after ー', () => {
    expect(kanaReadings('ロック')).toContain('rokku');
    expect(kanaReadings('まっちゃ')).toEqual(
      expect.arrayContaining(['matcha', 'maccha', 'mattya']),
    );
    expect(kanaReadings('コーヒー')?.[0]).toBe('koohii');
    expect(kanaReadings('とうきょう')).toEqual(expect.arrayContaining(['toukyou', 'tookyoo']));
  });

  it('refuses what is not only kana', () => {
    expect(kanaReadings('a')).toBeNull();
    expect(kanaReadings('漢字')).toBeNull();
    expect(kanaReadings('アa')).toBeNull();
    expect(kanaReadings('ー')).toBeNull();
    expect(kanaReadings('ッ')).toBeNull();
    expect(kanaReadings('')).toBeNull();
  });
});

describe('isRightReading', () => {
  it('accepts the usual spellings', () => {
    const shi = kanaReadings('シ') ?? [];
    expect(isRightReading('shi', shi)).toBe(true);
    expect(isRightReading(' SI ', shi)).toBe(true);
    expect(isRightReading('chi', shi)).toBe(false);
    expect(isRightReading('', shi)).toBe(false);
    expect(isRightReading('tōkyō', kanaReadings('とうきょう') ?? [])).toBe(true);
    expect(isRightReading("kan'i", kanaReadings('かんい') ?? [])).toBe(true);
  });

  it('normalizes case, spaces, hyphens and macrons', () => {
    expect(normalizeRomaji(' Ko-Hī ')).toBe('kohii');
  });
});

describe('kanaWords', () => {
  it('finds the words in kana of a thing to know', () => {
    expect(kanaWords('ア')).toEqual(['ア']);
    expect(kanaWords('ア (a)')).toEqual(['ア']);
    expect(kanaWords('ア イ ウ エ オ')).toEqual(['ア', 'イ', 'ウ', 'エ', 'オ']);
    expect(kanaWords('か、き、か')).toEqual(['か', 'き']);
    expect(kanaWords('règles de katakanisation')).toEqual([]);
    expect(kanaWords('Em7 → G')).toEqual([]);
  });
});

describe('kanaExercises', () => {
  const items = [
    { id: 'a', label: 'ア', done: true },
    { id: 'ka', label: 'カ キ', done: false },
    { id: 'rules', label: 'règles de katakanisation', done: false },
    { id: 'sa', label: 'サ', done: false },
  ];

  it('takes the things not checked first, one exercise per word', () => {
    expect(kanaWordCount(items)).toBe(4);
    const exercises = kanaExercises(items, 3, () => 0.5);
    expect(exercises).toHaveLength(3);
    expect(exercises.map((exercise) => exercise.prompt.text).sort()).toEqual(['カ', 'キ', 'サ']);
    const ka = exercises.find((exercise) => exercise.prompt.text === 'カ');
    expect(ka).toEqual({
      kind: 'recognition',
      prompt: { text: 'カ' },
      expected: { answers: ['ka'] },
      targets: ['ka'],
    });
  });

  it('gives as many as there are words, at most', () => {
    expect(kanaExercises(items, 20)).toHaveLength(4);
    expect(kanaExercises([], 10)).toEqual([]);
  });
});

describe('trainingScore', () => {
  it('counts a right answer 1 and a partial one ½', () => {
    expect(trainingScore(['correct', 'correct', 'wrong', 'skipped'])).toBe(50);
    expect(trainingScore(['correct', 'partial'])).toBe(75);
    expect(trainingScore([])).toBe(0);
    expect(formatPoints(['correct', 'partial', 'wrong'])).toBe('1,5');
  });
});

describe('a training written by the AI', () => {
  it("starts as hard as the skill's level", () => {
    expect([0, 1, 2, 3, 4].map(difficultyOfLevel)).toEqual([
      'easy',
      'easy',
      'medium',
      'hard',
      'hard',
    ]);
  });

  it('aims at a skill or an entry', () => {
    const request = {
      space_id: '5d1c2b3a-0000-4000-8000-000000000001',
      skill_id: null,
      entry_id: null,
      item_id: null,
      format: 'mcq',
      count: 5,
      difficulty: 'easy',
      request: null,
      now: '2026-12-22T10:00:00.000Z',
    };
    expect(trainingGenerateRequestSchema.safeParse(request).success).toBe(false);
    expect(
      trainingGenerateRequestSchema.safeParse({
        ...request,
        entry_id: '5d1c2b3a-0000-4000-8000-000000000002',
      }).success,
    ).toBe(true);
    expect(
      trainingGenerateRequestSchema.safeParse({
        ...request,
        entry_id: '5d1c2b3a-0000-4000-8000-000000000002',
        format: 'recognition',
      }).success,
    ).toBe(false);
  });
});

describe('the correction by the AI', () => {
  it('knows which exercises the AI corrects', () => {
    expect(isAiCorrected('translation')).toBe(true);
    expect(isAiCorrected('handwriting')).toBe(true);
    expect(isAiCorrected('mcq')).toBe(false);
    expect(isAiCorrected('recognition')).toBe(false);
  });

  it('compares a typed answer without the AI, case, spaces and punctuation aside', () => {
    expect(sameWrittenAnswer('Watashi wa gakusei desu.', 'watashi wa  gakusei desu')).toBe(true);
    expect(sameWrittenAnswer('わたしは がくせいです。', 'わたしはがくせいです')).toBe(false);
    expect(sameWrittenAnswer('わたしは、がくせいです。', 'わたしは がくせいです')).toBe(true);
    expect(sameWrittenAnswer('', '')).toBe(false);
    expect(sameWrittenAnswer('neko', 'inu')).toBe(false);
  });

  it('takes at most five photos', () => {
    const request = { training_id: '5d1c2b3a-0000-4000-8000-000000000001', photo_ids: [] };
    expect(trainingCorrectRequestSchema.safeParse(request).success).toBe(true);
    expect(
      trainingCorrectRequestSchema.safeParse({
        ...request,
        photo_ids: Array.from({ length: 6 }, () => request.training_id),
      }).success,
    ).toBe(false);
  });
});

describe('a training from the exercises of a document', () => {
  const base = {
    space_id: '5d1c2b3a-0000-4000-8000-000000000001',
    skill_id: null,
    entry_id: '5d1c2b3a-0000-4000-8000-000000000002',
    item_id: null,
    format: 'open',
    count: 10,
    difficulty: 'medium',
    request: null,
    file_id: '5d1c2b3a-0000-4000-8000-000000000003',
    now: '2026-12-23T10:00:00.000Z',
  };

  it('takes the file of an entry, from one page to another', () => {
    expect(trainingGenerateRequestSchema.safeParse(base).success).toBe(true);
    expect(
      trainingGenerateRequestSchema.safeParse({ ...base, page_from: 2, page_to: 4 }).success,
    ).toBe(true);
    expect(
      trainingGenerateRequestSchema.safeParse({ ...base, page_from: 4, page_to: 2 }).success,
    ).toBe(false);
    expect(
      trainingGenerateRequestSchema.safeParse({
        ...base,
        entry_id: null,
        skill_id: '5d1c2b3a-0000-4000-8000-000000000004',
      }).success,
    ).toBe(false);
  });
});
