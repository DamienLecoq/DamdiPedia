import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { buildSourcePath } from '../../src/coach/source-path';
import type { StoredEntry } from '../../src/librarian/store';
import { fakeStore, IDS } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the path built from a source (step 4, added lot): a playlist of twelve
// Japanese lessons, its first video a channel trailer, asked of the real Gemini. Run by
// `npm run eval:source-path`; skipped without GEMINI_API_KEY and GEMINI_MODEL. One call.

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
    const used = new Set(items.flatMap((item) => (item.resource ? [item.resource.entry_id] : [])));
    const teaching = LESSONS.slice(1).map((_, index) => lesson(index + 2));
    expect(teaching.filter((id) => used.has(id)).length).toBeGreaterThanOrEqual(10);
    // The trailer teaches nothing.
    expect(used.has(lesson(1))).toBe(false);
    // Most of the path comes from the source.
    expect(items.filter((item) => item.general).length).toBeLessThanOrEqual(items.length / 3);
    // Hiragana come before katakana: the first item pointing to each.
    const first = (id: string) => items.findIndex((item) => item.resource?.entry_id === id);
    expect(first(lesson(2))).toBeLessThan(first(lesson(6)));
    expect(path.intro.trim()).not.toBe('');
  });
});
