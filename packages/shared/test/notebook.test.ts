import { describe, expect, it } from 'vitest';
import {
  docToMarkdown,
  notebookFileName,
  notebookMarkdown,
  type FieldDef,
  type NotebookEntry,
} from '../src';

const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (...content: object[]) => ({ type: 'paragraph', content });

const LESSON_DEFS: FieldDef[] = [
  { key: 'chapitre', label: 'Chapitre', kind: 'entry_ref' },
  {
    key: 'statut',
    label: 'Statut',
    kind: 'status',
    options: [
      { value: 'a_voir', label: 'À voir' },
      { value: 'vu', label: 'Vu' },
    ],
  },
  { key: 'note', label: 'Note', kind: 'rating20' },
  { key: 'duree', label: 'Durée', kind: 'duration' },
  { key: 'vue_le', label: 'Vue le', kind: 'date' },
  { key: 'refaite', label: 'Refaite', kind: 'checkbox' },
  { key: 'vide', label: 'Vide', kind: 'text' },
];

function entry(patch: Partial<NotebookEntry>): NotebookEntry {
  return {
    title: 'Les hiragana',
    typeName: 'Leçon',
    defs: [],
    values: {},
    content: null,
    items: [],
    transcripts: [],
    files: [],
    ...patch,
  };
}

describe('notebookMarkdown', () => {
  it('writes each entry under its heading: fields, notes, things to know, transcripts, files', () => {
    const markdown = notebookMarkdown({
      title: 'Japonais',
      exportedAt: '2026-12-21T10:00:00.000Z',
      titles: { 'aaaaaaaa-0000-4000-8000-000000000001': 'Les kana' },
      entries: [
        entry({
          defs: LESSON_DEFS,
          values: {
            chapitre: 'AAAAAAAA-0000-4000-8000-000000000001',
            statut: 'vu',
            note: 14.5,
            duree: 90,
            vue_le: '2026-12-20',
            refaite: false,
            vide: '  ',
          },
          content: {
            type: 'doc',
            content: [
              { type: 'heading', attrs: { level: 1 }, content: [text('Les voyelles')] },
              paragraph(text('a i u e o, voir '), {
                type: 'mention',
                attrs: { id: 'x', label: 'Les kana' },
              }),
            ],
          },
          transcripts: [
            {
              name: 'cours 1.mp4',
              lines: [
                { start_s: 0, text: 'Bonjour à tous.' },
                { start_s: 754.6, text: 'Les  voyelles\nd’abord.' },
              ],
            },
            { name: 'vide.mp4', lines: [] },
          ],
          files: [
            { name: 'cours.pdf', kind: 'pdf', page_count: 12 },
            { name: 'tableau.png', kind: 'image', page_count: 1 },
          ],
        }),
        entry({
          title: ' ',
          typeName: 'Compétence',
          items: [
            { label: 'Lire les kana', done: true },
            { label: 'Écrire *ka*', done: false },
          ],
        }),
      ],
    });

    expect(markdown).toBe(
      [
        '# Japonais',
        'Fiches exportées de DamdiPedia le 21/12/2026 : 2 fiches. Chaque fiche commence par un titre de niveau 2.',
        '## Les hiragana',
        [
          '- Type : Leçon',
          '- Chapitre : Les kana',
          '- Statut : Vu',
          '- Note : 14,5/20',
          '- Durée : 1 h 30',
          '- Vue le : 20/12/2026',
          '- Refaite : non',
        ].join('\n'),
        '### Les voyelles',
        'a i u e o, voir @Les kana',
        '### Transcription de « cours 1.mp4 »',
        '- 0:00 — Bonjour à tous.\n- 12:34 — Les voyelles d’abord.',
        '### Fichiers joints (à ajouter au carnet comme sources à part)',
        '- cours.pdf (PDF, 12 pages)\n- tableau.png (image)',
        '## Sans titre',
        '- Type : Compétence',
        '### Choses à savoir',
        '- Lire les kana (acquise)\n- Écrire \\*ka\\* (à apprendre)',
      ].join('\n\n') + '\n',
    );
  });

  it('says so when it holds a single entry, and leaves out a link to an unknown entry', () => {
    const markdown = notebookMarkdown({
      title: 'Les hiragana',
      exportedAt: '2026-01-05T00:00:00.000Z',
      titles: {},
      entries: [
        entry({
          defs: LESSON_DEFS,
          values: { chapitre: 'aaaaaaaa-0000-4000-8000-000000000009' },
        }),
      ],
    });
    expect(markdown).toContain('le 05/01/2026 : une fiche.');
    expect(markdown).not.toContain('Chapitre');
  });
});

describe('docToMarkdown with a heading shift', () => {
  it('moves the headings down, six at most', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [text('A')] },
        { type: 'heading', attrs: { level: 5 }, content: [text('B')] },
      ],
    };
    expect(docToMarkdown(doc, () => null, { headingShift: 2 })).toBe('#### A\n\n###### B');
  });
});

describe('notebookFileName', () => {
  it('names the file after what it holds, for any system', () => {
    expect(notebookFileName('Japonais')).toBe('Japonais (DamdiPedia).md');
    expect(notebookFileName('Cours : chapitre 3 / kanji')).toBe(
      'Cours chapitre 3 kanji (DamdiPedia).md',
    );
    expect(notebookFileName('  ')).toBe('Fiches (DamdiPedia).md');
  });
});
