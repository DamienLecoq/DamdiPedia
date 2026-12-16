import type { LibrarianAnswer } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { checkAnswer, MAX_ENTRY_OPERATIONS } from '../src/librarian/check';
import { buildLibrarianPrompt, type LibrarianContext } from '../src/librarian/context';
import type { ContextEntry } from '../src/librarian/store';
import {
  a1Answer,
  A1_TEXT,
  IDS,
  KANA,
  NOW,
  SKILLS,
  SPACES,
  TYPES,
  WONDERWALL,
  sequentialIds,
} from './fixtures';

function a1Context(overrides: Partial<LibrarianContext> = {}): LibrarianContext {
  return {
    rawText: A1_TEXT,
    now: NOW,
    spaces: SPACES,
    types: TYPES,
    entries: [WONDERWALL, KANA],
    skills: SKILLS,
    spaceHint: null,
    profile: '',
    ...overrides,
  };
}

type WrittenAnswer = Omit<LibrarianAnswer, 'new_fields' | 'evidence' | 'checks'> &
  Partial<Pick<LibrarianAnswer, 'new_fields' | 'evidence' | 'checks'>>;

function check(answer: WrittenAnswer, context = a1Context(), moreEntries: ContextEntry[] = []) {
  const { refs } = buildLibrarianPrompt(context);
  return checkAnswer({
    answer: { new_fields: [], evidence: [], checks: [], ...answer },
    context,
    refs,
    moreEntries,
    newId: sequentialIds(),
  });
}

type Operation = LibrarianAnswer['operations'][number];

function update(entry: string, fields: Operation['fields'], extra: Partial<Operation> = {}) {
  return {
    op: 'update_entry',
    entry,
    new_ref: null,
    type: null,
    title: null,
    fields,
    note: null,
    reason: 'raison',
    quote: '',
    ...extra,
  } satisfies Operation;
}

function create(title: string, type = 't1', extra: Partial<Operation> = {}) {
  return {
    op: 'create_entry',
    entry: null,
    new_ref: null,
    type,
    title,
    fields: [],
    note: null,
    reason: 'raison',
    quote: '',
    ...extra,
  } satisfies Operation;
}

function session(overrides: Partial<LibrarianAnswer['session']> = {}): LibrarianAnswer['session'] {
  return {
    space: 's1',
    date: '2026-12-13',
    duration_min: null,
    summary: 'Résumé',
    mentions: [],
    difficulties: [],
    ...overrides,
  };
}

describe('checkAnswer', () => {
  it('turns the answer to the reference capture into a session and proposals', () => {
    const { session: filed, proposals } = check(a1Answer());

    expect(filed).toMatchObject({ space_id: IDS.guitare, date: '2026-12-13', duration_min: 45 });
    expect(filed.content_text.split('\n')).toHaveLength(4);
    expect(filed.content).toMatchObject({ type: 'doc' });

    expect(proposals.map((proposal) => proposal.op)).toEqual([
      'update_entry',
      'create_entry',
      'link',
      'link',
    ]);
    const [change, creation, toWonderwall, toNew] = proposals;
    expect(change).toMatchObject({
      target_entry_id: IDS.wonderwall,
      payload: { fields: { statut: 'appris', capo: 2, grattage: '↓ ↓↑ ↑↓↑', bpm: 87 } },
      preview: { title: 'Wonderwall', type_name: 'Morceau', before: { statut: 'en_cours' } },
      reason: 'Morceau joué en entier',
      quote: 'J’ai enfin Wonderwall en entier',
    });
    expect(change?.preview.fields.map((def) => def.key)).toEqual([
      'statut',
      'capo',
      'grattage',
      'bpm',
    ]);
    expect(creation).toMatchObject({
      target_entry_id: null,
      payload: {
        type_id: IDS.morceau,
        space_ids: [IDS.guitare],
        title: 'Hotel California',
        fields: { statut: 'a_apprendre' },
        content_text: 'Conseillé par un ami.',
      },
      preview: { title: 'Hotel California', type_name: 'Morceau', note: 'Conseillé par un ami.' },
    });
    expect(toWonderwall).toMatchObject({
      target_entry_id: IDS.wonderwall,
      payload: { from: { session: true }, to: { entry_id: IDS.wonderwall }, kind: 'mentions' },
      preview: { title: 'Wonderwall' },
    });
    expect(toNew).toMatchObject({
      target_entry_id: null,
      payload: { from: { session: true }, to: { proposal_id: creation?.id } },
      preview: { title: 'Hotel California' },
    });
    expect(new Set(proposals.map((proposal) => proposal.id)).size).toBe(4);
  });

  it('drops unknown references', () => {
    const { proposals } = check({
      session: session({ mentions: ['e9', 'n4', 'e2'] }),
      operations: [
        update('e9', [{ key: 'statut', value: 'Appris' }]),
        update('n1', [{ key: 'statut', value: 'Appris' }]),
        create('Nouveau', 't9'),
        create('   '),
      ],
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ op: 'link', target_entry_id: IDS.kana });
  });

  it('keeps only the values that fit their field and change something', () => {
    const { proposals } = check({
      session: session(),
      operations: [
        update('e1', [
          { key: 'statut', value: 'Terminé' },
          { key: 'capo', value: '15' },
          { key: 'tempo', value: '90' },
          { key: 'accords', value: 'Em7, G, Dsus4, A7sus4' },
          { key: 'bpm', value: '87 bpm' },
        ]),
      ],
    });
    expect(proposals[0]).toMatchObject({ op: 'update_entry', payload: { fields: { bpm: 87 } } });
    expect(proposals[0]?.preview.before).toEqual({});
  });

  it('drops a change that changes nothing, but keeps the mention', () => {
    const { proposals } = check({
      session: session({ mentions: ['e1'] }),
      operations: [update('e1', [{ key: 'statut', value: 'En cours' }])],
    });
    expect(proposals.map((proposal) => proposal.op)).toEqual(['link']);
  });

  it('changes an entry that exists instead of creating it twice', () => {
    const { proposals } = check({
      session: session({ mentions: ['n1'] }),
      operations: [
        create(' wonderwall ', 't1', {
          new_ref: 'n1',
          fields: [{ key: 'statut', value: 'appris' }],
        }),
      ],
    });
    expect(proposals.map((proposal) => [proposal.op, proposal.target_entry_id])).toEqual([
      ['update_entry', IDS.wonderwall],
      ['link', IDS.wonderwall],
    ]);
  });

  it('finds the entry to change among those found by its title', () => {
    const hotel: ContextEntry = {
      id: '00000000-0000-4000-8000-0000000000c9',
      type_id: IDS.morceau,
      title: 'Hotel California',
      fields: {},
      updated_at: '2026-01-01T00:00:00Z',
      space_ids: [IDS.guitare],
    };
    const { proposals } = check(a1Answer(), a1Context(), [hotel]);
    expect(proposals.map((proposal) => [proposal.op, proposal.target_entry_id])).toEqual([
      ['update_entry', IDS.wonderwall],
      ['update_entry', hotel.id],
      ['link', IDS.wonderwall],
      ['link', hotel.id],
    ]);
  });

  it('keeps a quote only when the capture says it', () => {
    const { proposals } = check({
      session: session(),
      operations: [
        update('e1', [{ key: 'bpm', value: '87' }], { quote: '« à 87  BPM »' }),
        update('e1', [{ key: 'capo', value: '2' }], { quote: 'à 90 bpm' }),
        create('Hotel California', 't1', { quote: 'Un ami m’a conseillé Hotel California' }),
      ],
    });
    expect(proposals[0]).toMatchObject({
      quote: 'à 87  BPM',
      payload: { fields: { bpm: 87, capo: 2 } },
    });
    expect(proposals[1]).toMatchObject({ op: 'create_entry', quote: null });
  });

  it('dates the session from the day the user writes', () => {
    const day = (date: string) =>
      check({ session: session({ date }), operations: [] }).session.date;
    expect(day('2026-12-12')).toBe('2026-12-12');
    expect(day('2026-12-14')).toBe('2026-12-13');
    expect(day('2026-02-30')).toBe('2026-12-13');
    expect(day('hier')).toBe('2026-12-13');
  });

  it('keeps a plausible duration only', () => {
    const minutes = (duration_min: number | null) =>
      check({ session: session({ duration_min }), operations: [] }).session.duration_min;
    expect(minutes(44.6)).toBe(45);
    expect(minutes(0)).toBeNull();
    expect(minutes(-5)).toBeNull();
    expect(minutes(2000)).toBeNull();
    expect(minutes(null)).toBeNull();
  });

  it('files the session in the space given last time when the answer names none', () => {
    const answer = { session: session({ space: 's9' }), operations: [] };
    expect(check(answer, a1Context({ spaceHint: IDS.japonais })).session.space_id).toBe(
      IDS.japonais,
    );
    expect(check(answer, a1Context({ spaces: [SPACES[0]!] })).session.space_id).toBe(IDS.guitare);
    expect(() => check(answer)).toThrow();
  });

  it('keeps the capture as the session text when the summary is empty', () => {
    const { session: filed } = check({ session: session({ summary: '  ' }), operations: [] });
    expect(filed.content_text).toBe(A1_TEXT);
  });

  it('files a new entry where its type is used', () => {
    const { proposals } = check({
      session: session(),
      operations: [create('Les katakana', 't2', { fields: [{ key: 'vue', value: 'non' }] })],
    });
    expect(proposals[0]).toMatchObject({
      payload: { type_id: IDS.lecon, space_ids: [IDS.japonais], fields: { vue: false } },
    });
  });

  it('merges two changes of one entry and creates a title once', () => {
    const { proposals } = check({
      session: session(),
      operations: [
        update('e1', [{ key: 'capo', value: '2' }]),
        create('Hotel California'),
        update('e1', [{ key: 'bpm', value: '87' }]),
        create('hotel california'),
      ],
    });
    expect(proposals.map((proposal) => proposal.op)).toEqual([
      'update_entry',
      'create_entry',
      'link',
      'link',
    ]);
    expect(proposals[0]).toMatchObject({ payload: { fields: { capo: 2, bpm: 87 } } });
  });

  it('proposes a bounded number of entries', () => {
    const operations = Array.from({ length: 14 }, (_, index) => create(`Morceau ${index + 1}`));
    const { proposals } = check({ session: session(), operations });
    expect(proposals.filter((proposal) => proposal.op === 'create_entry')).toHaveLength(
      MAX_ENTRY_OPERATIONS,
    );
  });
});

describe('new fields (spec 6.2, point 5)', () => {
  type NewField = LibrarianAnswer['new_fields'][number];
  const field = (overrides: Partial<NewField> = {}): NewField => ({
    type: 't1',
    label: 'Tonalité',
    kind: 'select',
    unit: null,
    options: ['Mi mineur', 'Sol majeur'],
    reason: 'Tu la donnes souvent',
    quote: 'passage Em7 → G',
    ...overrides,
  });
  const fieldsOf = (
    newFields: NewField[],
    refusedFields: Array<{ type_id: string; label: string }> = [],
  ) => {
    const context = a1Context();
    const { refs } = buildLibrarianPrompt(context);
    return checkAnswer({
      answer: { ...a1Answer(), new_fields: newFields },
      context,
      refs,
      refusedFields,
      newId: sequentialIds(),
    }).proposals.filter((proposal) => proposal.op === 'add_field');
  };

  it('proposes a field the type lacks, always before the links', () => {
    const context = a1Context();
    const { refs } = buildLibrarianPrompt(context);
    const { proposals } = checkAnswer({
      answer: { ...a1Answer(), new_fields: [field()] },
      context,
      refs,
      newId: sequentialIds(),
    });
    expect(proposals.map((proposal) => proposal.op)).toEqual([
      'update_entry',
      'create_entry',
      'add_field',
      'link',
      'link',
    ]);
    expect(proposals[2]).toMatchObject({
      target_entry_id: null,
      payload: {
        type_id: IDS.morceau,
        field: {
          key: 'tonalite',
          label: 'Tonalité',
          kind: 'select',
          options: [
            { value: 'mi_mineur', label: 'Mi mineur' },
            { value: 'sol_majeur', label: 'Sol majeur' },
          ],
        },
      },
      preview: { title: 'Morceau', type_name: 'Morceau' },
      quote: 'passage Em7 → G',
    });
  });

  it('keeps a number with its unit, and one field at most', () => {
    const kept = fieldsOf([
      field({ label: 'Durée de travail', kind: 'number', unit: 'min', options: [] }),
      field({ label: 'Tonalité' }),
    ]);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.payload).toMatchObject({
      field: { key: 'duree_de_travail', kind: 'number', unit: 'min' },
    });
  });

  it('drops a field the type has, one refused before, or one that does not hold', () => {
    expect(fieldsOf([field({ label: 'capo' })])).toEqual([]);
    expect(fieldsOf([field()], [{ type_id: IDS.morceau, label: 'tonalite' }])).toEqual([]);
    expect(fieldsOf([field({ kind: 'chords' })])).toEqual([]);
    expect(fieldsOf([field({ options: ['Mi mineur'] })])).toEqual([]);
    expect(fieldsOf([field({ type: 't9' })])).toEqual([]);
    expect(fieldsOf([field({ quote: 'une phrase jamais écrite' })])).toEqual([]);
  });
});

describe('checkAnswer, skills', () => {
  const evidence = (
    skill: string,
    note: string | null,
    quote = 'Je bloque encore sur le passage Em7 → G',
  ) => ({
    skill,
    note,
    reason: 'travaillé',
    quote,
  });

  it('proposes the session as evidence for the skill worked on, with its note (annex A1)', () => {
    const { session: filed, proposals } = check(
      a1Answer({
        session: { ...a1Answer().session, difficulties: ['passage Em7 → G', 'Passage Em7 → G '] },
        evidence: [evidence('k1', 'Difficulté sur le passage Em7 → G.'), evidence('k1', null)],
      }),
    );
    expect(filed.difficulties).toBe('passage Em7 → G');
    const added = proposals.filter((proposal) => proposal.op === 'add_evidence');
    expect(added).toMatchObject([
      {
        target_entry_id: IDS.accords,
        payload: { skill_id: IDS.accords, note: 'Difficulté sur le passage Em7 → G.' },
        preview: { title: 'Changements d’accords', note: 'Difficulté sur le passage Em7 → G.' },
        quote: 'Je bloque encore sur le passage Em7 → G',
      },
    ]);
    // Never checked: the text says it still blocks.
    expect(proposals.some((proposal) => proposal.op === 'check_item')).toBe(false);
  });

  it('keeps no difficulty when the text gives none', () => {
    expect(check(a1Answer()).session.difficulties).toBeNull();
  });

  it('checks the things to know the text says acquired, with the evidence of their skill', () => {
    const { proposals } = check(
      a1Answer({
        checks: [
          { item: 'k2.1', reason: 'vue', quote: '' },
          { item: 'k2.1', reason: 'encore', quote: '' },
          { item: 'k9.1', reason: 'inconnue', quote: '' },
          { item: 'k2', reason: 'pas une chose à savoir', quote: '' },
        ],
      }),
    );
    const skillOps = proposals.filter(
      (proposal) => proposal.op === 'add_evidence' || proposal.op === 'check_item',
    );
    expect(skillOps).toMatchObject([
      {
        op: 'add_evidence',
        target_entry_id: IDS.katakana,
        payload: { skill_id: IDS.katakana, note: null },
      },
      {
        op: 'check_item',
        target_entry_id: IDS.katakana,
        payload: { item_id: IDS.presentation, skill_id: IDS.katakana },
        preview: { title: 'Katakana', item: 'présentation' },
      },
    ]);
  });

  it('drops evidence for a skill it was not given', () => {
    const { proposals } = check(a1Answer({ evidence: [evidence('k7', null), evidence('', null)] }));
    expect(proposals.some((proposal) => proposal.op === 'add_evidence')).toBe(false);
  });
});
