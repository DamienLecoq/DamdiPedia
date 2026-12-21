import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { buildSourcePath } from '../../src/coach/source-path';
import type { StoredEntry } from '../../src/librarian/store';
import { fakeStore, IDS } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the path built from a source (step 4, added lot): a playlist of twelve
// Japanese lessons, its first video a channel trailer, asked of the real Gemini. Run by
// `npm run eval:source-path`; skipped without GEMINI_API_KEY and GEMINI_MODEL. One call, three
// for the long playlist below, and one for the path extended by exercises.

const SOURCE_ID = '00000000-0000-4000-8000-0000000000e1';
const lesson = (n: number) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;

const LESSONS: Array<[string, string]> = [
  ['Bienvenue sur la chaîne !', 'Présentation de la chaîne et du programme. Abonne-toi !'],
  ['Les hiragana : あ い う え お', 'La première ligne des hiragana, prononciation et tracé.'],
  ['Les hiragana : か さ た な', 'Les lignes K, S, T et N.'],
  ['Les hiragana : は ま や ら わ を ん', 'Les dernières lignes, et le ん.'],
  ['Le dakuten et le handakuten', 'Les sons voisés : が, ざ, だ, ば, ぱ.'],
  ['Les katakana : ア à ソ', 'Les katakana des lignes A, K et S.'],
  ['Les katakana : タ à ン', 'La suite des katakana.'],
  ['Les sons longs en katakana', 'Le trait ー et les mots étrangers : コーヒー, ケーキ.'],
  ['La particule は', 'Le thème de la phrase : わたしは がくせいです.'],
  ['La particule を', 'Le complément d’objet : パンを たべます.'],
  ['です et ます', 'La forme polie des phrases.'],
  ['Se présenter : はじめまして', 'Dire son nom, son âge et ce qu’on fait.'],
];

const SOURCE: StoredEntry = {
  id: SOURCE_ID,
  type_id: '00000000-0000-4000-8000-0000000000e0',
  title: 'Cours de japonais !',
  fields: { source_kind: 'playlist' },
  content: null,
  content_text: '',
  deleted_at: null,
  type_name: 'Source',
  system_kind: 'source',
  type_fields: [],
  space_ids: [IDS.japonais],
};

describe.skipIf(noGemini)('Path built from a playlist, real Gemini', () => {
  it('covers the lessons in their order, each thing to know pointing to its lesson', async ({
    skip,
  }) => {
    const store = fakeStore({
      entry: SOURCE,
      tree: { skills: [], links: [] },
      lessons: {
        [SOURCE_ID]: LESSONS.map(([title, text], index) => ({
          id: lesson(index + 1),
          title,
          order: index + 1,
          text,
        })),
      },
    });
    const ai = createGeminiProvider({ apiKey, model });
    const path = await real(
      () =>
        buildSourcePath(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { source_id: SOURCE_ID, space_id: IDS.japonais },
        ),
      skip,
      'du parcours depuis une source',
    );
    console.log(JSON.stringify(path, null, 2));

    const items = path.skills.flatMap((skill) => skill.items);
    expect(path.skills.length).toBeGreaterThanOrEqual(2);
    // Chapters (units), then fine skills: about one for one to three lessons.
    const chapters = new Set(
      path.skills.flatMap((skill) => (skill.part_of ? [skill.part_of] : [])),
    );
    expect(chapters.size).toBeGreaterThanOrEqual(1);
    expect(path.skills.filter((skill) => !chapters.has(skill.id)).length).toBeGreaterThanOrEqual(4);
    // Every lesson that teaches something serves at least one thing to know.
    const used = new Set(
      items.flatMap((item) => item.resources.map((resource) => resource.entry_id)),
    );
    const teaching = LESSONS.slice(1).map((_, index) => lesson(index + 2));
    expect(teaching.filter((id) => used.has(id)).length).toBeGreaterThanOrEqual(10);
    // The trailer teaches nothing.
    expect(used.has(lesson(1))).toBe(false);
    // Most of the path comes from the source.
    expect(items.filter((item) => item.general).length).toBeLessThanOrEqual(items.length / 3);
    // Hiragana come before katakana: the first item pointing to each.
    const first = (id: string) =>
      items.findIndex((item) => item.resources.some((resource) => resource.entry_id === id));
    expect(first(lesson(2))).toBeLessThan(first(lesson(6)));
    expect(path.intro.trim()).not.toBe('');
  });
});

// A long playlist: 44 lessons in four parts, each description padded with what channels add under
// their videos, so that the source is read in two parts and then brought together. Three calls.
const TOPICS: Array<[string, string[]]> = [
  [
    'écriture',
    [
      'Hiragana : la ligne あ',
      'Hiragana : les lignes か et さ',
      'Hiragana : les lignes た et な',
      'Hiragana : les lignes は et ま',
      'Hiragana : les lignes や, ら, わ et ん',
      'Katakana : la ligne ア',
      'Katakana : les lignes カ à ナ',
      'Katakana : les lignes ハ à ン',
      'Les sons longs et le petit ッ',
      'Premiers kanji : 一 二 三 人 日',
      'Les kanji : radicaux et ordre des traits',
    ],
  ],
  [
    'grammaire',
    [
      'La particule は',
      'La particule が',
      'La particule を',
      'Les particules に et へ',
      'La particule で',
      'Les particules と et も',
      'La particule の',
      'です : la phrase nominale',
      'Poser une question avec か',
      'これ, それ, あれ',
      'Les adjectifs en い et en な',
    ],
  ],
  [
    'verbes',
    [
      'Les trois groupes de verbes',
      'La forme en ます',
      'La forme négative ません',
      'Le passé ました',
      'La forme en て',
      'Demander avec てください',
      'L’action en cours : ている',
      'La forme du dictionnaire',
      'La forme en ない',
      'Vouloir : たい',
      'Inviter : ましょう',
    ],
  ],
  [
    'quotidien',
    [
      'Les nombres de 1 à 100',
      'Les grands nombres',
      'Dire l’heure',
      'Les jours de la semaine',
      'Les mois et les dates',
      'La famille',
      'Les couleurs',
      'Au restaurant',
      'Faire des courses',
      'Demander son chemin',
      'Se présenter en entier',
    ],
  ],
];
const NOISE =
  ' Mon manuel de japonais est en lien juste en dessous. Abonne-toi et active la cloche pour ne rater aucune leçon ! Retrouve-moi sur Instagram, TikTok et Discord, où la communauté s’entraide chaque jour. Merci aux membres de la chaîne pour leur soutien. Musique libre de droits. Chapitres de la vidéo : 00:00 intro, 01:12 leçon, 12:40 exercices, 15:02 conclusion.'.repeat(
    8,
  );
const LONG = TOPICS.flatMap(([topic, titles]) =>
  titles.map((title) => ({ topic, title, text: `Dans cette leçon : ${title}.${NOISE}` })),
);

describe.skipIf(noGemini)('Path built from a long playlist read in parts, real Gemini', () => {
  it('keeps chapters and fine skills once the parts are brought together', async ({ skip }) => {
    const store = fakeStore({
      entry: SOURCE,
      tree: { skills: [], links: [] },
      lessons: {
        [SOURCE_ID]: LONG.map(({ title, text }, index) => ({
          id: lesson(index + 1),
          title,
          order: index + 1,
          text,
        })),
      },
    });
    const ai = createGeminiProvider({ apiKey, model });
    const path = await real(
      () =>
        buildSourcePath(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { source_id: SOURCE_ID, space_id: IDS.japonais },
        ),
      skip,
      'du parcours depuis une longue source',
    );
    console.log(JSON.stringify(path, null, 2));
    // Read in two parts, then brought together.
    expect(store.logUsage).toHaveBeenCalledTimes(3);

    const chapters = new Set(
      path.skills.flatMap((skill) => (skill.part_of ? [skill.part_of] : [])),
    );
    const fine = path.skills.filter((skill) => !chapters.has(skill.id));
    expect(chapters.size).toBeGreaterThanOrEqual(3);
    expect(fine.length).toBeGreaterThanOrEqual(11);
    const items = fine.flatMap((skill) => skill.items);
    const used = new Set(
      items.flatMap((item) => item.resources.map((resource) => resource.entry_id)),
    );
    expect(LONG.filter((_, index) => used.has(lesson(index + 1))).length).toBeGreaterThanOrEqual(
      35,
    );
    // The writing comes before the verbs.
    const first = (id: string) =>
      items.findIndex((item) => item.resources.some((resource) => resource.entry_id === id));
    expect(first(lesson(2))).toBeLessThan(first(lesson(25)));
  }, 300_000);
});

// A path already there, then a PDF of exercises: its pages should go to the things to know they
// make practise, rather than be written again; what is new becomes new things to know. One call.
const EXERCISES_ID = '00000000-0000-4000-8000-0000000000e2';
const PDF_ID = '00000000-0000-4000-8000-0000000000f2';
const KNOWN = {
  a: '00000000-0000-4000-8000-00000000b001',
  ka: '00000000-0000-4000-8000-00000000b002',
  sa: '00000000-0000-4000-8000-00000000b003',
  kata: '00000000-0000-4000-8000-00000000b004',
};
const EXERCISE_PAGES = [
  'Exercices de lecture : la ligne あ. Lis à voix haute : あい, いえ, うえ, あお. Recopie あ い う え お.',
  'Exercices de lecture : la ligne か. Lis : かき, きく, こえ, いけ. Relie chaque hiragana à son son.',
  'Exercices : la ligne さ. Lis : さけ, すし, そこ, あさ. Écris les mots dictés.',
  'Exercices de katakana : la ligne ア. Lis : アイ, エア. Retrouve les katakana dans la grille.',
  'Nouveau : les nombres de un à dix en kanji, 一 二 三 四 五 六 七 八 九 十. Exercices : écris les nombres.',
];

describe.skipIf(noGemini)('A path extended by a PDF of exercises, real Gemini', () => {
  it('adds the pages to the things to know already there, and the rest as new ones', async ({
    skip,
  }) => {
    const store = fakeStore({
      entry: {
        ...SOURCE,
        id: EXERCISES_ID,
        title: 'Cahier d’exercices',
        fields: {},
        type_name: 'Note',
        system_kind: null,
      },
      tree: {
        skills: [
          {
            id: IDS.kana,
            title: 'Hiragana',
            level: 1,
            space_ids: [IDS.japonais],
            items: [
              { id: KNOWN.a, label: 'Lire la ligne あ', done: false },
              { id: KNOWN.ka, label: 'Lire la ligne か', done: false },
              { id: KNOWN.sa, label: 'Lire la ligne さ', done: false },
            ],
          },
          {
            id: IDS.katakana,
            title: 'Katakana',
            level: 0,
            space_ids: [IDS.japonais],
            items: [{ id: KNOWN.kata, label: 'Lire la ligne ア', done: false }],
          },
        ],
        links: [],
      },
      pages: {
        [EXERCISES_ID]: EXERCISE_PAGES.map((text, index) => ({
          file_id: PDF_ID,
          file_name: 'exercices.pdf',
          kind: 'pdf',
          page: index + 1,
          text,
        })),
      },
    });
    const ai = createGeminiProvider({ apiKey, model });
    const path = await real(
      () =>
        buildSourcePath(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { source_id: EXERCISES_ID, space_id: IDS.japonais },
        ),
      skip,
      'du parcours étendu par des exercices',
    );
    console.log(JSON.stringify(path, null, 2));

    const items = path.skills.flatMap((skill) => skill.items);
    const attached = items.filter((item) => item.existing_item_id !== null);
    // At least three of the four things to know already there get their page of exercises.
    expect(new Set(attached.map((item) => item.existing_item_id)).size).toBeGreaterThanOrEqual(3);
    for (const item of attached) {
      expect(item.resources.every((resource) => resource.file_id === PDF_ID)).toBe(true);
    }
    const pageOf = (id: string) =>
      attached.find((item) => item.existing_item_id === id)?.resources[0]?.page;
    if (pageOf(KNOWN.ka) !== undefined) expect(pageOf(KNOWN.ka)).toBe(2);
    // No new thing to know repeats one already there.
    const fresh = items.filter((item) => item.existing_item_id === null);
    const known = ['lire la ligne あ', 'lire la ligne か', 'lire la ligne さ', 'lire la ligne ア'];
    expect(fresh.some((item) => known.includes(item.label.trim().toLowerCase()))).toBe(false);
    // The numbers are new: a thing to know pointing to page 5.
    expect(fresh.some((item) => item.resources.some((resource) => resource.page === 5))).toBe(true);
  });
});
