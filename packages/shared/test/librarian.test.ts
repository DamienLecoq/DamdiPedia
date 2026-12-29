import { describe, expect, it } from 'vitest';
import {
  aiProposalSchema,
  createdEntryId,
  fieldValueFromText,
  librarianAnswerSchema,
  normalizeWords,
  type FieldDef,
} from '../src';

const status: FieldDef = {
  key: 'statut',
  label: 'Statut',
  kind: 'status',
  options: [
    { value: 'a_apprendre', label: 'À apprendre' },
    { value: 'appris', label: 'Appris' },
  ],
};

describe('fieldValueFromText', () => {
  it('reads options by label or value, accents and case aside', () => {
    expect(fieldValueFromText(status, 'Appris')).toBe('appris');
    expect(fieldValueFromText(status, 'a apprendre')).toBe('a_apprendre');
    expect(fieldValueFromText(status, 'a_apprendre')).toBe('a_apprendre');
    expect(fieldValueFromText(status, 'Oublié')).toBeUndefined();
    expect(
      fieldValueFromText(
        { ...status, key: 'styles', kind: 'multi_select' },
        'Appris, à apprendre et inconnu',
      ),
    ).toEqual(['appris', 'a_apprendre']);
  });

  it('reads numbers with their unit, within the bounds', () => {
    const bpm: FieldDef = { key: 'bpm', label: 'BPM', kind: 'number', unit: 'bpm', min: 20 };
    expect(fieldValueFromText(bpm, '87 bpm')).toBe(87);
    expect(fieldValueFromText(bpm, '7,5')).toBeUndefined();
    expect(fieldValueFromText({ ...bpm, min: 0 }, '7,5')).toBe(7.5);
    expect(fieldValueFromText(bpm, 'rapide')).toBeUndefined();
    expect(fieldValueFromText({ key: 'note', label: 'Note', kind: 'rating20' }, '15.3')).toBe(15.5);
    expect(fieldValueFromText({ key: 'note', label: 'Note', kind: 'rating20' }, '21')).toBe(
      undefined,
    );
    expect(fieldValueFromText({ key: 'duree', label: 'Durée', kind: 'duration' }, '1h30')).toBe(90);
  });

  it('reads a number written with spaces between its thousands', () => {
    const volume: FieldDef = { key: 'volume', label: 'Volume', kind: 'number', unit: 'kg' };
    expect(fieldValueFromText(volume, '9 816,6 kg')).toBe(9816.6);
    expect(fieldValueFromText(volume, '12\u202f500')).toBe(12500);
    expect(fieldValueFromText(volume, '1 2')).toBe(1);
  });

  it('brings a rating given on another scale back to 20', () => {
    const note: FieldDef = { key: 'note', label: 'Note', kind: 'rating20' };
    expect(fieldValueFromText(note, '10/10')).toBe(20);
    expect(fieldValueFromText(note, '4 sur 5')).toBe(16);
    expect(fieldValueFromText(note, '7,5/10')).toBe(15);
    expect(fieldValueFromText(note, '14/20')).toBe(14);
    expect(fieldValueFromText(note, '14')).toBe(14);
    expect(fieldValueFromText(note, '12/10')).toBeUndefined();
  });

  it('reads dates, checkboxes and links, and leaves out what does not fit', () => {
    const date: FieldDef = { key: 'vu', label: 'Vu le', kind: 'date' };
    expect(fieldValueFromText(date, '2026-12-13')).toBe('2026-12-13');
    expect(fieldValueFromText(date, '1/12/2026')).toBe('2026-12-01');
    expect(fieldValueFromText(date, '2026-02-30')).toBeUndefined();
    const done: FieldDef = { key: 'chante', label: 'Chanté', kind: 'checkbox' };
    expect(fieldValueFromText(done, 'Oui')).toBe(true);
    expect(fieldValueFromText(done, 'non')).toBe(false);
    expect(fieldValueFromText(done, 'peut-être')).toBeUndefined();
    const link: FieldDef = { key: 'tuto', label: 'Tutoriel', kind: 'url' };
    expect(fieldValueFromText(link, 'https://example.org/tuto')).toBe('https://example.org/tuto');
    expect(fieldValueFromText(link, 'le tuto de Marty')).toBeUndefined();
    expect(fieldValueFromText({ key: 'g', label: 'Partition', kind: 'file' }, 'tab.pdf')).toBe(
      undefined,
    );
    expect(fieldValueFromText({ key: 'n', label: 'Notes', kind: 'text' }, '   ')).toBeUndefined();
  });

  it('normalizes words for comparison', () => {
    expect(normalizeWords('  À  l’Aise ')).toBe("a l'aise");
  });
});

describe('librarian schemas', () => {
  it('reads an answer of the AI', () => {
    const answer = librarianAnswerSchema.parse({
      session: {
        space: 's1',
        date: '2026-12-13',
        duration_min: 45,
        summary: 'Ok',
        mentions: ['e1'],
        difficulties: ['Le passage Em7 → G'],
      },
      operations: [
        {
          op: 'update_entry',
          entry: 'e1',
          new_ref: null,
          type: null,
          title: null,
          fields: [{ key: 'statut', value: 'Appris' }],
          note: null,
          reason: 'Appris en entier',
          quote: 'J’ai enfin Wonderwall en entier',
        },
      ],
      new_fields: [],
      evidence: [
        { skill: 'k1', note: 'Em7 → G', reason: 'Travaillé', quote: 'J’ai bossé Em7 → G' },
      ],
      checks: [{ item: 'k1.2', reason: 'Su', quote: 'Je sais passer de C à G' }],
    });
    expect(answer.operations[0]?.fields).toEqual([{ key: 'statut', value: 'Appris' }]);
    expect(answer.session.difficulties).toEqual(['Le passage Em7 → G']);
    expect(answer.evidence[0]?.skill).toBe('k1');
    expect(answer.checks[0]?.item).toBe('k1.2');
  });

  it('reads a stored proposal, and a damaged preview reads as empty', () => {
    const row = {
      id: '8d4f8c6e-0a6b-4f0e-9f53-2f1f9c1c0b7e',
      capture_id: null,
      op: 'update_entry',
      target_entry_id: null,
      payload: { fields: {} },
      preview: { title: 'Wonderwall', type_name: 'Morceau', fields: [status, { key: 'Bad' }] },
      reason: '',
      quote: null,
      position: 1,
      status: 'pending',
    };
    const proposal = aiProposalSchema.parse(row);
    expect(proposal.preview).toEqual({
      title: 'Wonderwall',
      type_name: 'Morceau',
      fields: [status],
      before: {},
      note: null,
    });
    expect(aiProposalSchema.parse({ ...row, preview: 'cassé' }).preview.title).toBe('');
    expect(proposal.result).toBeNull();
  });

  it('gives the entry an applied creation made', () => {
    const entryId = '6c1b0f4e-2d0a-4c55-9c1e-1f2a3b4c5d6e';
    expect(createdEntryId({ op: 'create_entry', result: { entry_id: entryId } })).toBe(entryId);
    expect(createdEntryId({ op: 'create_entry', result: null })).toBeNull();
    expect(createdEntryId({ op: 'update_entry', result: { entry_id: entryId } })).toBeNull();
  });
});
