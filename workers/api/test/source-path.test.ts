import { SOURCE_PATH_LIMITS, type AiProvider, type SourcePathAnswer } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  buildSourcePath,
  buildSourcePrompt,
  checkSourcePath,
  loadSourceContext,
  splitUnits,
  type SourceUnit,
} from '../src/coach/source-path';
import { EntryAiError, type EntryAiDeps } from '../src/entry/ask';
import type { SkillTree, StoredEntry } from '../src/librarian/store';
import { fakeStore, IDS, sequentialIds } from './fixtures';

const PLAYLIST_ID = '00000000-0000-4000-8000-0000000000e1';
const LESSON = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const FILE_ID = '00000000-0000-4000-8000-0000000000e9';

const PLAYLIST: StoredEntry = {
  id: PLAYLIST_ID,
  type_id: '00000000-0000-4000-8000-0000000000e0',
  title: 'Cours de japonais !',
  fields: { source_kind: 'playlist', url: 'https://www.youtube.com/playlist?list=PLabcdefghij' },
  content: null,
  content_text: '',
  deleted_at: null,
  type_name: 'Source',
  system_kind: 'source',
  type_fields: [],
  space_ids: [IDS.japonais],
};

const TREE: SkillTree = {
  skills: [
    {
      id: IDS.katakana,
      title: 'Katakana',
      level: 1,
      space_ids: [IDS.japonais],
      items: [{ label: 'La ligne ア', done: false }],
    },
  ],
  links: [],
};

function playlistStore(options: { pages?: boolean; tree?: SkillTree } = {}) {
  return fakeStore({
    entry: PLAYLIST,
    profile: 'Je débute le japonais.',
    tree: options.tree ?? TREE,
    lessons: {
      [PLAYLIST_ID]: [
        { id: LESSON(1), title: 'Les hiragana', order: 1, text: 'あ い う え お\nか き く け こ' },
        { id: LESSON(2), title: 'Leçon 2 : les katakana', order: 2, text: '' },
      ],
    },
    pages: options.pages
      ? {
          [PLAYLIST_ID]: [
            { file_id: FILE_ID, file_name: 'kana.pptx', kind: 'pptx', page: 3, text: 'Tableau' },
          ],
        }
      : {},
  });
}

function answering(...answers: unknown[]) {
  let call = 0;
  return {
    generateText: vi.fn(),
    generateStructured: vi.fn((_input: { prompt: string; system?: string }) =>
      Promise.resolve({
        data: answers[Math.min(call++, answers.length - 1)],
        model: 'gemini-test-001',
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    ),
  } satisfies AiProvider;
}

function deps(ai: AiProvider, store = playlistStore()): EntryAiDeps {
  return { ai, store, model: 'gemini-test', newId: sequentialIds() };
}

const REQUEST = { source_id: PLAYLIST_ID, space_id: IDS.japonais };

function answer(overrides: Partial<SourcePathAnswer> = {}): SourcePathAnswer {
  return {
    intro: 'La playlist couvre les kana.',
    skills: [
      { ref: 'k1', title: 'Kana', part_of: null, after: [], items: [] },
      {
        ref: 'k2',
        title: 'Hiragana',
        part_of: 'k1',
        after: [],
        items: [
          { label: 'La ligne あ', resource: 'L1', general: false },
          { label: 'La ligne あ', resource: 'L1', general: false },
          { label: 'Les sons voisés', resource: 'L9', general: false },
        ],
      },
      {
        ref: 's1',
        title: 'Katakana',
        part_of: 'k1',
        after: ['k2'],
        items: [
          { label: 'la ligne ア', resource: 'L2', general: false },
          { label: 'La ligne カ', resource: 'L2', general: false },
        ],
      },
      { ref: 'k3', title: 'Vide', part_of: null, after: [], items: [] },
    ],
    ...overrides,
  };
}

describe('a path built from a source: what the AI reads', () => {
  it('gives the lessons of a playlist in order, with their descriptions, and the skills there', async () => {
    const context = await loadSourceContext(deps(answering()), REQUEST);
    expect(context.units.map((unit) => [unit.ref, unit.label])).toEqual([
      ['L1', 'Leçon 1 : Les hiragana'],
      ['L2', 'Leçon 2 : les katakana'],
    ]);
    const { prompt, system } = buildSourcePrompt(context, context.units, 1, 1);
    expect(prompt).toContain(
      "La source : « Cours de japonais ! » (Source), dans l'espace « Japonais ».",
    );
    expect(prompt).toContain('L1 — Leçon 1 : Les hiragana\nあ い う え お か き く け こ');
    expect(prompt).toContain('L2 — Leçon 2 : les katakana');
    expect(prompt).toContain('- s1 : « Katakana » ; déjà notées : « La ligne ア »');
    expect(prompt).toContain('Je débute le japonais.');
    expect(system).toContain('connaissance générale');
  });

  it('gives the pages and slides of the files of an entry', async () => {
    const context = await loadSourceContext(
      deps(answering(), playlistStore({ pages: true })),
      REQUEST,
    );
    expect(context.units[2]).toEqual({
      ref: 'P1',
      label: 'kana.pptx, diapo. 3',
      text: 'Tableau',
      resource: { entry_id: PLAYLIST_ID, file_id: FILE_ID, page: 3, label: 'kana.pptx, diapo. 3' },
    });
  });

  it('refuses a source with nothing to read, and an unknown space', async () => {
    const empty = fakeStore({ entry: { ...PLAYLIST, fields: { source_kind: 'pdf' } } });
    await expect(loadSourceContext(deps(answering(), empty), REQUEST)).rejects.toEqual(
      new EntryAiError('not_enrichable'),
    );
    await expect(
      loadSourceContext(deps(answering()), {
        ...REQUEST,
        space_id: IDS.guitare.replace('a1', 'ff'),
      }),
    ).rejects.toEqual(new EntryAiError('not_found'));
  });
});

describe('a path built from a source: what is kept of the answer', () => {
  const units: SourceUnit[] = [
    {
      ref: 'L1',
      label: 'Leçon 1 : Les hiragana',
      text: '',
      resource: { entry_id: LESSON(1), file_id: null, page: null, label: 'Leçon 1 : Les hiragana' },
    },
    {
      ref: 'L2',
      label: 'Leçon 2 : les katakana',
      text: '',
      resource: { entry_id: LESSON(2), file_id: null, page: null, label: 'Leçon 2 : les katakana' },
    },
  ];

  it('keeps the skills, their things to know once, their resources and their links', () => {
    const path = checkSourcePath(answer(), units, TREE, sequentialIds(), false);
    const [kana, hiragana, katakana] = path.skills;
    expect(path.skills).toHaveLength(3);
    expect(kana).toMatchObject({ title: 'Kana', existing_id: null, part_of: null, items: [] });
    expect(hiragana).toMatchObject({ title: 'Hiragana', part_of: kana?.id });
    expect(hiragana?.items).toEqual([
      { label: 'La ligne あ', resource: units[0]?.resource, general: false },
      // A resource the source does not have: from general knowledge.
      { label: 'Les sons voisés', resource: null, general: true },
    ]);
    // An existing skill keeps its title and gets only what it does not have.
    expect(katakana).toMatchObject({
      existing_id: IDS.katakana,
      title: 'Katakana',
      part_of: kana?.id,
      after: [hiragana?.id],
      items: [{ label: 'La ligne カ', resource: units[1]?.resource, general: false }],
    });
    expect(path.intro).toBe('La playlist couvre les kana.');
  });

  it('completes a skill already there when a new one has its name', () => {
    const path = checkSourcePath(
      answer({
        skills: [
          {
            ref: 'k1',
            title: ' katakana ',
            part_of: null,
            after: [],
            items: [{ label: 'La ligne サ', resource: null, general: true }],
          },
        ],
      }),
      units,
      TREE,
      sequentialIds(),
      true,
    );
    expect(path.skills).toEqual([
      expect.objectContaining({ existing_id: IDS.katakana, title: 'Katakana' }),
    ]);
    expect(path.truncated).toBe(true);
  });

  it('refuses a path without any thing to know', () => {
    expect(() =>
      checkSourcePath(
        answer({ skills: [{ ref: 'k1', title: 'Kana', part_of: null, after: [], items: [] }] }),
        units,
        TREE,
        sequentialIds(),
        false,
      ),
    ).toThrow();
  });
});

describe('a long source', () => {
  function unit(index: number, length: number): SourceUnit {
    return {
      ref: `P${index}`,
      label: `cours.pdf, p. ${index}`,
      text: 'x'.repeat(length),
      resource: { entry_id: PLAYLIST_ID, file_id: FILE_ID, page: index, label: '' },
    };
  }

  it('is read in parts, the end left out past the last one', () => {
    const big = SOURCE_PATH_LIMITS.chunkChars / 2;
    const { parts, cut } = splitUnits(Array.from({ length: 4 }, (_, i) => unit(i + 1, big)));
    expect(parts.map((part) => part.map((u) => u.ref))).toEqual([['P1'], ['P2'], ['P3'], ['P4']]);
    expect(cut).toBe(false);
    expect(
      splitUnits(Array.from({ length: SOURCE_PATH_LIMITS.chunks + 2 }, (_, i) => unit(i, big))).cut,
    ).toBe(true);
  });

  it('asks the AI for each part, then brings them together', async () => {
    const pages = Array.from({ length: 90 }, (_, index) => ({
      file_id: FILE_ID,
      file_name: 'cours.pdf',
      kind: 'pdf',
      page: index + 1,
      text: 'x'.repeat(SOURCE_PATH_LIMITS.unitChars),
    }));
    const store = fakeStore({
      entry: { ...PLAYLIST, fields: { source_kind: 'pdf' } },
      tree: { skills: [], links: [] },
      pages: { [PLAYLIST_ID]: pages },
    });
    const part = (ref: string) =>
      answer({
        skills: [
          {
            ref: 'k1',
            title: `Partie ${ref}`,
            part_of: null,
            after: [],
            items: [{ label: `Ce que dit ${ref}`, resource: ref, general: false }],
          },
        ],
      });
    const ai = answering(part('P1'), part('P50'), part('P90'), {
      intro: 'Tout le cours.',
      skills: [
        {
          ref: 'k1',
          title: 'Le cours',
          part_of: null,
          after: [],
          items: [
            { label: 'Ce que dit P1', resource: 'P1', general: false },
            { label: 'Ce que dit P90', resource: 'P90', general: false },
          ],
        },
      ],
    });
    const path = await buildSourcePath(deps(ai, store), REQUEST);
    expect(ai.generateStructured).toHaveBeenCalledTimes(4);
    const merge = ai.generateStructured.mock.calls[3]?.[0].prompt ?? '';
    expect(merge).toContain('Partie 2 : ');
    expect(merge).toContain('« Ce que dit P50 » → P50');
    expect(path.skills[0]?.items.map((item) => item.resource?.page)).toEqual([1, 90]);
    expect(store.logUsage).toHaveBeenCalledTimes(4);
  });
});
