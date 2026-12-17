import type { AiProvider, CoachPathAnswer } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { EntryAiError, type EntryAiDeps } from '../src/entry/ask';
import { buildPathPrompt, checkPath, loadPathContext, proposePath } from '../src/coach/path';
import {
  CHORDS_ENTRY,
  CHORDS_ITEMS,
  CHORDS_SESSION,
  fakeStore,
  IDS,
  NOW,
  sequentialIds,
  WONDERWALL_ENTRY,
} from './fixtures';

function answering(data: unknown) {
  return {
    generateText: vi.fn(),
    generateStructured: vi.fn((_input: { prompt: string; system?: string }) =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    ),
  } satisfies AiProvider;
}

function chordsStore(entry = CHORDS_ENTRY) {
  return fakeStore({
    entry,
    links: [
      CHORDS_SESSION,
      {
        entry_id: IDS.wonderwall,
        kind: 'prerequisite_of',
        outgoing: true,
        title: 'Wonderwall',
        type_id: IDS.morceau,
        fields: {},
        excerpt: '',
      },
    ],
    skillItems: { [IDS.accords]: CHORDS_ITEMS },
    profile: 'Guitare folk depuis deux ans.',
  });
}

function deps(
  ai: AiProvider,
  store = chordsStore(),
): EntryAiDeps & {
  store: ReturnType<typeof fakeStore>;
} {
  return { ai, store, model: 'gemini-test', newId: sequentialIds() };
}

const REQUEST = { skill_id: IDS.accords, now: NOW };

function answer(overrides: Partial<CoachPathAnswer> = {}): CoachPathAnswer {
  return {
    intro: 'Tu sais passer de C à G ; reste Em7 → G, qui te bloque.',
    steps: [
      {
        item: 'i1',
        label: 'Em7 → G',
        advice: 'Enchaîne-le 20 fois à 70 bpm, puis monte de 10.',
        general: true,
      },
      { item: null, label: 'G → D', advice: 'Même méthode.', general: false },
    ],
    ...overrides,
  };
}

describe('the Coach’s path: what it reads (spec 6.4, mode base_general)', () => {
  it('gives the skill, its level, its things to know, its links and the difficulties of its sessions', async () => {
    const context = await loadPathContext(deps(answering(null)), REQUEST);
    const { prompt, refs, system } = buildPathPrompt(context);
    expect(prompt).toContain('La compétence : « Changements d’accords » (espace : « Guitare »)');
    expect(prompt).toContain('Niveau choisi : Découverte.');
    expect(prompt).toContain('Choses à savoir déjà cochées : « C → G »');
    expect(prompt).toContain('- i1 : « Em7 → G »');
    expect(prompt).toContain('Elle prépare « Wonderwall »');
    expect(prompt).toContain('2026-12-12 : « Séance de 45 min.');
    expect(prompt).toContain('difficultés notées : « le passage Em7 → G »');
    expect(prompt).toContain('Guitare folk depuis deux ans.');
    expect(refs.get('i1')?.id).toBe(IDS.em7);
    expect(system).toContain('connaissance générale');
  });

  it('refuses what is not a skill', async () => {
    await expect(
      loadPathContext(deps(answering(null), chordsStore(WONDERWALL_ENTRY)), REQUEST),
    ).rejects.toEqual(new EntryAiError('not_found'));
  });
});

describe('the Coach’s path: what is kept of the answer', () => {
  const refs = new Map([['i1', CHORDS_ITEMS[1]!]]);

  it('keeps the steps in their order, a new thing to know always from general knowledge', () => {
    expect(checkPath(answer(), refs, CHORDS_ITEMS)).toEqual({
      intro: 'Tu sais passer de C à G ; reste Em7 → G, qui te bloque.',
      steps: [
        {
          item_id: IDS.em7,
          label: 'Em7 → G',
          advice: 'Enchaîne-le 20 fois à 70 bpm, puis monte de 10.',
          general: true,
        },
        { item_id: null, label: 'G → D', advice: 'Même méthode.', general: true },
      ],
    });
  });

  it('drops what is checked, said twice or made up, and reads an unknown reference by its label', () => {
    const path = checkPath(
      answer({
        steps: [
          { item: 'i9', label: ' em7  →  g ', advice: '', general: false },
          { item: 'i1', label: 'Em7 → G', advice: 'Encore', general: false },
          { item: null, label: 'C → G', advice: '', general: true },
          { item: null, label: '  ', advice: '', general: true },
          ...['A', 'B', 'C', 'D', 'E', 'F'].map((label) => ({
            item: null,
            label: `Accord ${label}`,
            advice: '',
            general: true,
          })),
        ],
      }),
      refs,
      CHORDS_ITEMS,
    );
    expect(path.steps.map((step) => step.item_id ?? step.label)).toEqual([
      IDS.em7,
      'Accord A',
      'Accord B',
      'Accord C',
      'Accord D',
      'Accord E',
    ]);
  });

  it('refuses a path without any step', () => {
    expect(() => checkPath(answer({ steps: [] }), refs, CHORDS_ITEMS)).toThrow();
  });

  it('asks the AI and logs its use', async () => {
    const ai = answering(answer());
    const coach = deps(ai);
    const path = await proposePath(coach, REQUEST);
    expect(path.steps).toHaveLength(2);
    expect(coach.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'coach_path', ok: true }),
    );
  });
});
