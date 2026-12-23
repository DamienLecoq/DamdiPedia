import { describe, expect, it } from 'vitest';
import {
  blockNode,
  blockToMarkdown,
  columnId,
  contentWithTemplate,
  blockToText,
  docBlocks,
  gridLineText,
  minutesText,
  toggleGridCell,
  readBlock,
  templateDoc,
  upgradeDoc,
  type Block,
} from '../src/blocks';
import { docToText, type DocNode } from '../src/content';
import { proposedTypeSchema, typeContentsResponseSchema } from '../src/setup';
import { docToMarkdown } from '../src/export';

const INGREDIENTS: Block = {
  kind: 'table',
  config: {
    title: 'Ingrédients',
    columns: [
      { id: 'quantite', label: 'Quantité', kind: 'number', unit: 'g' },
      { id: 'ingredient', label: 'Ingrédient', kind: 'text', unit: null },
      { id: 'bio', label: 'Bio', kind: 'checkbox', unit: null },
    ],
  },
  data: {
    rows: [{ quantite: 250, ingredient: 'farine', bio: true }, { ingredient: 'sel' }, {}],
  },
};

const STRUCTURE: Block = {
  kind: 'sections',
  config: { title: 'Structure', line_label: 'Rythme', text_label: 'Remarques', repeats: true },
  data: {
    sections: [
      { name: 'Intro', line: 'BD HH SD HH', text: '', repeat: 2 },
      { name: 'Couplet', line: '', text: '', repeat: 1 },
    ],
  },
};

const STEPS: Block = {
  kind: 'steps',
  config: { title: 'Préparation', durations: true },
  data: {
    steps: [
      { text: 'Mélanger', minutes: 10, done: true },
      { text: 'Cuire', minutes: 65, done: false },
    ],
  },
};

describe('general blocks', () => {
  it('reads a block leniently: a damaged part is set back, an unknown kind is nothing', () => {
    expect(readBlock({ kind: 'chart', config: {}, data: {} })).toBeNull();
    expect(readBlock(null)).toBeNull();
    expect(
      readBlock({
        kind: 'table',
        config: {
          title: 7,
          columns: [
            { id: 'a', label: 'A', kind: 'date' },
            { id: 'a', label: 'Encore A' },
          ],
        },
        data: { rows: 'non' },
      }),
    ).toEqual({
      kind: 'table',
      config: { title: '', columns: [{ id: 'a', label: 'A', kind: 'text', unit: null }] },
      data: { rows: [] },
    });
    expect(
      readBlock({ kind: 'sections', config: {}, data: { sections: [{ name: 'A', repeat: 99 }] } }),
    ).toEqual({
      kind: 'sections',
      config: { title: '', line_label: null, text_label: null, repeats: false },
      data: { sections: [{ name: 'A', line: '', text: '', repeat: 1 }] },
    });
  });

  it('gives search the text of what is filled only', () => {
    const doc = templateDoc([INGREDIENTS, STRUCTURE, STEPS]);
    expect(docToText(doc)).toBe(
      [
        'Ingrédients',
        '250 g | farine | ✓',
        'sel',
        'Structure',
        'Intro ×2',
        'BD HH SD HH',
        'Préparation',
        'Mélanger',
        'Cuire',
      ].join('\n'),
    );
    // An empty template says nothing about the entry.
    const empty = templateDoc([{ ...STEPS, data: { steps: [] } }]);
    expect(docToText(empty)).toBe('');
  });

  it('exports each block in readable Markdown', () => {
    expect(blockToMarkdown(INGREDIENTS)).toBe(
      [
        '**Ingrédients**',
        '',
        '| Quantité (g) | Ingrédient | Bio |',
        '| --- | --- | --- |',
        '| 250 | farine | ✓ |',
        '|  | sel |  |',
      ].join('\n'),
    );
    expect(blockToMarkdown(STEPS)).toBe(
      [
        '**Préparation**',
        '',
        '1. ~~Mélanger~~ (10 min)',
        '2. Cuire (1 h 05)',
        '',
        'Total : 1 h 15',
      ].join('\n'),
    );
    expect(blockToMarkdown(STRUCTURE)).toContain('*Intro ×2*  \n`BD HH SD HH`');
    const markdown = docToMarkdown({ type: 'doc', content: [blockNode(STEPS)] }, () => null);
    expect(markdown).toContain('2. Cuire (1 h 05)');
  });

  it('opens a song grid of step 6, lot 2 as sections, and leaves other documents alone', () => {
    const old = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Mon morceau' }] },
        {
          type: 'songGrid',
          attrs: { sections: [{ name: 'Refrain', chords: 'C G', repeat: 2, lyrics: 'La la' }] },
        },
      ],
    };
    const upgraded = upgradeDoc(old);
    expect(docBlocks(upgraded)).toEqual([
      {
        kind: 'sections',
        config: { title: '', line_label: 'Accords', text_label: 'Paroles', repeats: true },
        data: { sections: [{ name: 'Refrain', line: 'C G', text: 'La la', repeat: 2 }] },
      },
    ]);
    const plain = { type: 'doc', content: [{ type: 'paragraph' }] };
    expect(upgradeDoc(plain)).toBe(plain);
  });

  it('puts the captured text before the template’s blocks', () => {
    const template = templateDoc([STEPS]);
    const captured: DocNode = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'De mamie.' }] }],
    };
    expect(contentWithTemplate(captured, template)?.content?.map((node) => node.type)).toEqual([
      'paragraph',
      'configBlock',
      'paragraph',
    ]);
    expect(contentWithTemplate(captured, null)).toBe(captured);
    expect(contentWithTemplate(null, template)).toEqual(template);
    expect(templateDoc([])).toBeNull();
  });

  it('makes column ids and durations readable', () => {
    expect(columnId('Quantité (g)', [])).toBe('quantite-g');
    expect(columnId('Quantité (g)', ['quantite-g'])).toBe('quantite-g-2');
    expect(columnId('!!', [])).toBe('colonne');
    expect(minutesText(45)).toBe('45 min');
    expect(minutesText(120)).toBe('2 h');
  });

  describe('grid', () => {
    const rhythm = readBlock({
      kind: 'grid',
      config: {
        title: 'Rythme',
        rows: [
          { id: 'hh', label: 'Charleston', sound: 'high' },
          { id: 'bd', label: 'Grosse caisse', sound: 'thump' },
          { id: 'hh', label: 'Double', sound: 'low' },
        ],
        cells: 8,
        group: 4,
        count: 'beats',
      },
      data: { tempo: 1000, on: { hh: [6, 0, 2, 4, 2, 12], bd: [0, 4], gone: [1] } },
    });

    it('reads a grid leniently: repeated lines, unknown sounds and stray cells left out', () => {
      if (rhythm?.kind !== 'grid') throw new Error('no grid');
      expect(rhythm.config.rows).toEqual([
        { id: 'hh', label: 'Charleston', sound: 'high' },
        { id: 'bd', label: 'Grosse caisse', sound: null },
      ]);
      expect(rhythm.data).toEqual({ tempo: 90, on: { hh: [0, 2, 4, 6], bd: [0, 4] } });
    });

    it('checks a cell, and gives its lines as text and Markdown', () => {
      if (rhythm?.kind !== 'grid') throw new Error('no grid');
      const next = toggleGridCell(toggleGridCell(rhythm, 'bd', 6), 'bd', 0);
      expect(next.data.on.bd).toEqual([4, 6]);
      expect(toggleGridCell(toggleGridCell(next, 'bd', 4), 'bd', 6).data.on.bd).toBeUndefined();
      expect(gridLineText(rhythm, rhythm.config.rows[0]!)).toBe('x-x- x-x-');
      expect(blockToText(rhythm)).toBe('Rythme\nCharleston : x-x- x-x-\nGrosse caisse : x--- x---');
      expect(blockToMarkdown(rhythm)).toBe(
        '**Rythme**\n\n```\nCharleston    | x-x- x-x-\nGrosse caisse | x--- x---\n```\n\n90 bpm',
      );
    });

    it('names the days of a week grid', () => {
      const week = readBlock({
        kind: 'grid',
        config: {
          title: 'Semaine',
          rows: [{ id: 'squat', label: 'Squat', sound: null }],
          cells: 7,
          group: 7,
          count: 'days',
        },
        data: { on: { squat: [0, 2, 4] } },
      });
      if (week?.kind !== 'grid') throw new Error('no grid');
      expect(blockToText(week)).toBe('Semaine\nSquat : Lun, Mer, Ven');
      expect(blockToMarkdown(week)).toBe('**Semaine**\n\n- Squat : Lun, Mer, Ven');
    });
  });

  describe('notation', () => {
    it('reads a notation leniently: an unknown format is plain text, guitar by default', () => {
      expect(
        readBlock({ kind: 'notation', config: { title: 'Riff', format: 'midi' }, data: {} }),
      ).toEqual({
        kind: 'notation',
        config: { title: 'Riff', format: 'monospace', instrument: 'guitar' },
        data: { text: '' },
      });
    });

    it('exports each format in the Markdown other tools read', () => {
      const notation = (format: string, text: string) => {
        const block = readBlock({
          kind: 'notation',
          config: { title: 'N', format },
          data: { text },
        });
        if (!block) throw new Error('no block');
        return blockToMarkdown(block);
      };
      expect(notation('formula', 'E = mc^2')).toBe('**N**\n\n$$\nE = mc^2\n$$');
      expect(notation('score', 'X:1\nK:C\nCDEF')).toBe('**N**\n\n```abc\nX:1\nK:C\nCDEF\n```');
      expect(notation('diagram', 'graph TD\nA --> B')).toContain('```mermaid\n');
      expect(notation('chords', 'Em7 G')).toBe('**N**\n\nEm7 G');
      expect(notation('monospace', 'e|--0--|')).toBe('**N**\n\n```\ne|--0--|\n```');
    });

    it('opens an older tablature as a notation in plain text', () => {
      const old = {
        type: 'doc',
        content: [{ type: 'tablature', content: [{ type: 'text', text: 'e|--0--|' }] }],
      };
      expect(docBlocks(upgradeDoc(old))).toEqual([
        {
          kind: 'notation',
          config: { title: '', format: 'monospace', instrument: 'guitar' },
          data: { text: 'e|--0--|' },
        },
      ]);
    });
  });

  it('leaves out a proposed block of a kind this version does not know, not the proposal', () => {
    const later = { kind: 'chart', config: { title: 'Courbe' }, data: {} };
    const type = proposedTypeSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Recette',
      icon: null,
      fields: [],
      blocks: [later, INGREDIENTS],
      reason: '',
    });
    expect(type.blocks.map((block) => block.kind)).toEqual(['table']);
    expect(typeContentsResponseSchema.parse({ fields: [], blocks: [later] }).blocks).toEqual([]);
  });
});
