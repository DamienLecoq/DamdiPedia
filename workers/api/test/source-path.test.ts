import {
  SOURCE_PATH_LIMITS,
  type AiProvider,
  type SourcePathAnswer,
  type SourcePathDraft,
} from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  buildSourcePath,
  buildSourcePrompt,
  checkSourcePath,
  flattenAnswer,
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

const ITEM_A = '00000000-0000-4000-8000-00000000a001';

const TREE: SkillTree = {
  skills: [
    {
      id: IDS.katakana,
      title: 'Katakana',
      level: 1,
      space_ids: [IDS.japonais],
      items: [{ id: ITEM_A, label: 'La ligne ア', done: false }],
    },
  ],
  links: [],
};

function playlistStore(
  options: {
    pages?: boolean;
    tree?: SkillTree;
    transcripts?: NonNullable<Parameters<typeof fakeStore>[0]>['transcripts'];
  } = {},
) {
  return fakeStore({
    transcripts: options.transcripts ?? {},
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

function answer(overrides: Partial<SourcePathDraft> = {}): SourcePathDraft {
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
          { existing: null, label: 'La ligne あ', resources: ['L1'], general: false },
          { existing: null, label: 'La ligne あ', resources: ['L1'], general: false },
          { existing: null, label: 'Les sons voisés', resources: ['L9'], general: false },
        ],
      },
      {
        ref: 's1',
        title: 'Katakana',
        part_of: 'k1',
        after: ['k2'],
        items: [
          { existing: null, label: 'la ligne ア', resources: ['L2'], general: false },
          { existing: null, label: 'La ligne カ', resources: ['L2'], general: false },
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
    // The things to know already there have a reference, to be given more resources.
    expect(prompt).toContain('- s1 : « Katakana » ; déjà notées : s1.1 « La ligne ア »');
    expect(prompt).toContain('Je débute le japonais.');
    expect(system).toContain('connaissance générale');
  });

  it('gives the moments of a lesson’s video after the lesson, when it is transcribed', async () => {
    const TRANSCRIPT_ID = '00000000-0000-4000-8000-0000000000f8';
    const store = playlistStore({
      transcripts: {
        [LESSON(2)]: [
          {
            id: TRANSCRIPT_ID,
            entry_id: LESSON(2),
            name: 'Les katakana',
            duration_s: 300,
            status: 'done',
            done_s: 300,
            language: 'fr',
            segments: [{ start_s: 62.5, end_s: 70, text: 'La ligne ア : a, i, u, e, o.' }],
          },
        ],
      },
    });
    const context = await loadSourceContext(deps(answering(), store), REQUEST);
    expect(context.units.map((unit) => [unit.ref, unit.label])).toEqual([
      ['L1', 'Leçon 1 : Les hiragana'],
      ['L2', 'Leçon 2 : les katakana'],
      ['M1', 'Leçon 2 : les katakana, 1:02'],
    ]);
    expect(context.units[2]?.resource).toEqual({
      entry_id: LESSON(2),
      file_id: null,
      page: null,
      transcript_id: TRANSCRIPT_ID,
      start_s: 62,
      label: 'Leçon 2 : les katakana, 1:02',
    });
    expect(store.entriesTranscripts).toHaveBeenCalledWith([LESSON(1), LESSON(2)], 10_000);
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
      resource: {
        entry_id: PLAYLIST_ID,
        file_id: FILE_ID,
        page: 3,
        transcript_id: null,
        start_s: null,
        label: 'kana.pptx, diapo. 3',
      },
    });
  });

  it('gives the transcripts of the recordings of an entry, in moments of a few minutes', async () => {
    const TRANSCRIPT_ID = '00000000-0000-4000-8000-0000000000f7';
    const long = 'Les particules は et が. '.repeat(60);
    const store = fakeStore({
      entry: { ...PLAYLIST, fields: { source_kind: 'mp4' } },
      tree: TREE,
      transcripts: {
        [PLAYLIST_ID]: [
          {
            id: TRANSCRIPT_ID,
            entry_id: PLAYLIST_ID,
            name: 'cours-4.mp4',
            duration_s: 1500,
            status: 'done',
            done_s: 1500,
            language: 'fr',
            segments: [
              { start_s: 0, end_s: 5, text: 'Bonjour.' },
              { start_s: 5.4, end_s: 30, text: long },
              { start_s: 754.6, end_s: 760, text: long },
              { start_s: 761, end_s: 765, text: 'À bientôt.' },
            ],
          },
        ],
      },
    });
    const context = await loadSourceContext(deps(answering(), store), REQUEST);
    expect(context.units.map((unit) => [unit.ref, unit.label, unit.text.length])).toEqual([
      ['M1', 'cours-4.mp4, 0:00', 9 + long.trim().length],
      ['M2', 'cours-4.mp4, 12:34', long.trim().length + 11],
    ]);
    expect(context.units[1]?.resource).toEqual({
      entry_id: PLAYLIST_ID,
      file_id: null,
      page: null,
      transcript_id: TRANSCRIPT_ID,
      start_s: 754,
      label: 'cours-4.mp4, 12:34',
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
      resource: {
        entry_id: LESSON(1),
        file_id: null,
        page: null,
        transcript_id: null,
        start_s: null,
        label: 'Leçon 1 : Les hiragana',
      },
    },
    {
      ref: 'L2',
      label: 'Leçon 2 : les katakana',
      text: '',
      resource: {
        entry_id: LESSON(2),
        file_id: null,
        page: null,
        transcript_id: null,
        start_s: null,
        label: 'Leçon 2 : les katakana',
      },
    },
  ];

  it('keeps the skills, their things to know once, their resources and their links', () => {
    const path = checkSourcePath(answer(), units, TREE, sequentialIds(), false);
    const [kana, hiragana, katakana] = path.skills;
    expect(path.skills).toHaveLength(3);
    expect(kana).toMatchObject({ title: 'Kana', existing_id: null, part_of: null, items: [] });
    expect(hiragana).toMatchObject({ title: 'Hiragana', part_of: kana?.id });
    expect(hiragana?.items).toEqual([
      {
        label: 'La ligne あ',
        existing_item_id: null,
        resources: [units[0]?.resource],
        general: false,
      },
      // A resource the source does not have: from general knowledge.
      { label: 'Les sons voisés', existing_item_id: null, resources: [], general: true },
    ]);
    // An existing skill keeps its title; a thing to know it has gets the resource instead.
    expect(katakana).toMatchObject({
      existing_id: IDS.katakana,
      title: 'Katakana',
      part_of: kana?.id,
      after: [hiragana?.id],
      items: [
        {
          label: 'La ligne ア',
          existing_item_id: ITEM_A,
          resources: [units[1]?.resource],
          general: false,
        },
        {
          label: 'La ligne カ',
          existing_item_id: null,
          resources: [units[1]?.resource],
          general: false,
        },
      ],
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
            items: [{ existing: null, label: 'La ligne サ', resources: [], general: true }],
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

  it('extends a path already there: pages added to a thing to know, named by its reference', () => {
    const pages: SourceUnit[] = [3, 4, 5, 6].map((page) => ({
      ref: `P${page - 2}`,
      label: `exercices.pdf, p. ${page}`,
      text: '',
      resource: {
        entry_id: PLAYLIST_ID,
        file_id: FILE_ID,
        page,
        transcript_id: null,
        start_s: null,
        label: `exercices.pdf, p. ${page}`,
      },
    }));
    const path = checkSourcePath(
      {
        intro: 'Des exercices.',
        skills: [
          {
            ref: 'k1',
            title: 'Exercices de lecture',
            part_of: null,
            after: [],
            items: [
              // Named by its reference, though proposed in another skill: it goes to its own.
              { existing: 's1.1', label: 'La ligne ア', resources: ['P1', 'P2'], general: false },
              {
                existing: 's1.1',
                label: 'La ligne ア',
                resources: ['P2', 'P3', 'P4'],
                general: false,
              },
              // Nothing to add: left out.
              { existing: 's1.1', label: 'La ligne ア', resources: ['P9'], general: false },
              { existing: null, label: 'Lire un menu', resources: ['P4'], general: false },
            ],
          },
        ],
      },
      pages,
      TREE,
      sequentialIds(),
      false,
    );
    const [reading, katakana] = path.skills;
    expect(reading).toMatchObject({
      title: 'Exercices de lecture',
      items: [{ label: 'Lire un menu', existing_item_id: null }],
    });
    expect(katakana).toMatchObject({ existing_id: IDS.katakana, part_of: null, after: [] });
    expect(katakana?.items).toEqual([
      {
        label: 'La ligne ア',
        existing_item_id: ITEM_A,
        // Each once, three at most.
        resources: [pages[0]?.resource, pages[1]?.resource, pages[2]?.resource],
        general: false,
      },
    ]);
  });

  it('leads each thing to know to the sentence about it, in the moment that teaches it', async () => {
    const TRANSCRIPT_ID = '00000000-0000-4000-8000-0000000000f9';
    const store = playlistStore({
      transcripts: {
        [LESSON(2)]: [
          {
            id: TRANSCRIPT_ID,
            entry_id: LESSON(2),
            name: 'Les katakana',
            duration_s: 300,
            status: 'done',
            done_s: 300,
            language: 'fr',
            segments: [
              { start_s: 4, end_s: 9, text: 'Bienvenue dans cette leçon.' },
              { start_s: 62.5, end_s: 70, text: 'La ligne ア : a, i, u, e, o.' },
              { start_s: 130.8, end_s: 140, text: 'La ligne カ : ka, ki, ku, ke, ko.' },
            ],
          },
        ],
      },
    });
    const context = await loadSourceContext(deps(answering(), store), REQUEST);
    const path = checkSourcePath(
      answer({
        skills: [
          {
            ref: 's1',
            title: 'Katakana',
            part_of: null,
            after: [],
            items: [
              // Already there, its name not copied: its own says what to look for.
              { existing: 's1.1', label: '', resources: ['M1', 'M1'], general: false },
              { existing: null, label: 'La ligne カ', resources: ['L2', 'M1'], general: false },
              { existing: null, label: 'Écrire son nom', resources: ['M1'], general: false },
            ],
          },
        ],
      }),
      context.units,
      TREE,
      sequentialIds(),
      false,
    );
    const moment = (label: string, start_s: number) => ({
      entry_id: LESSON(2),
      file_id: null,
      page: null,
      transcript_id: TRANSCRIPT_ID,
      start_s,
      label: `Leçon 2 : les katakana, ${label}`,
    });
    expect(path.skills[0]?.items.map((item) => [item.label, item.resources])).toEqual([
      ['La ligne ア', [moment('1:02', 62)]],
      ['La ligne カ', [context.units[1]?.resource, moment('2:10', 130)]],
      // Nothing said of it in these words: the beginning of the moment.
      ['Écrire son nom', [moment('0:04', 4)]],
    ]);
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

describe('the chapters of the answer', () => {
  it('makes a chapter the unit of its skills, and a chapter of one skill that skill alone', () => {
    const items = [{ existing: null, label: 'La ligne あ', resources: ['L1'], general: false }];
    expect(
      flattenAnswer({
        intro: 'Les kana.',
        chapters: [
          {
            ref: 'c1',
            title: 'Kana',
            after: [],
            skills: [
              { ref: 'k1', title: 'Hiragana', after: [], items },
              { ref: 'k2', title: 'Katakana', after: ['k1'], items },
            ],
          },
          {
            ref: 'c2',
            title: 'Seul',
            after: ['c1'],
            skills: [{ ref: 'k3', title: 'Kanji', after: [], items }],
          },
          { ref: 'c3', title: 'Vide', after: [], skills: [] },
          {
            ref: 'c4',
            title: 'Après',
            after: ['c2'],
            skills: [{ ref: 'k4', title: 'Lire', after: [], items }],
          },
        ],
      }).skills.map((skill) => [skill.ref, skill.part_of, skill.after]),
    ).toEqual([
      ['c1', null, []],
      ['k1', 'c1', []],
      ['k2', 'c1', ['k1']],
      ['k3', null, ['c1']],
      // What pointed to a chapter of one skill points to that skill.
      ['k4', null, ['k3']],
    ]);
  });
});

describe('a long source', () => {
  function unit(index: number, length: number): SourceUnit {
    return {
      ref: `P${index}`,
      label: `cours.pdf, p. ${index}`,
      text: 'x'.repeat(length),
      resource: {
        entry_id: PLAYLIST_ID,
        file_id: FILE_ID,
        page: index,
        transcript_id: null,
        start_s: null,
        label: '',
      },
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
    const part = (ref: string): SourcePathAnswer => ({
      intro: `La partie ${ref}.`,
      chapters: [
        {
          ref: 'c1',
          title: `Partie ${ref}`,
          after: [],
          skills: [
            {
              ref: 'k1',
              title: `Début ${ref}`,
              after: [],
              items: [
                { existing: null, label: `Ce que dit ${ref}`, resources: [ref], general: false },
              ],
            },
            { ref: 'k2', title: `Suite ${ref}`, after: ['k1'], items: [] },
          ],
        },
      ],
    });
    const ai = answering(part('P1'), part('P50'), part('P90'), {
      intro: 'Tout le cours.',
      chapters: [
        {
          ref: 'c1',
          title: 'Le cours',
          after: [],
          skills: [
            {
              ref: 'k1',
              title: 'Le début',
              after: [],
              items: [
                { existing: null, label: 'Ce que dit P1', resources: ['P1'], general: false },
              ],
            },
            {
              ref: 'k2',
              title: 'La fin',
              after: ['k1'],
              items: [
                { existing: null, label: 'Ce que dit P90', resources: ['P90'], general: false },
              ],
            },
          ],
        },
      ],
    } satisfies SourcePathAnswer);
    const path = await buildSourcePath(deps(ai, store), REQUEST);
    expect(ai.generateStructured).toHaveBeenCalledTimes(4);
    const merge = ai.generateStructured.mock.calls[3]?.[0].prompt ?? '';
    expect(merge).toContain('Partie 2 : ');
    expect(merge).toContain('« Ce que dit P50 » → P50');
    // Each part's refs are its own: k1 of part 2 is p2k1.
    expect(merge).toContain('- chapitre p2c1 « Partie P50 »');
    expect(merge).toContain('  - p2k2 « Suite P50 » (après p2k1)');
    const [chapter, first, last] = path.skills;
    expect(chapter).toMatchObject({ title: 'Le cours', part_of: null, items: [] });
    expect(first).toMatchObject({ title: 'Le début', part_of: chapter?.id });
    expect(last).toMatchObject({ part_of: chapter?.id, after: [first?.id] });
    expect(
      path.skills.flatMap((skill) => skill.items.map((item) => item.resources[0]?.page)),
    ).toEqual([1, 90]);
    expect(store.logUsage).toHaveBeenCalledTimes(4);
  });
});
