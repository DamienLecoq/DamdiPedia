import { describe, expect, it } from 'vitest';
import {
  blockNode,
  blockToMarkdown,
  columnId,
  contentWithTemplate,
  docBlocks,
  minutesText,
  readBlock,
  templateDoc,
  upgradeDoc,
  type Block,
} from '../src/blocks';
import { docToText, type DocNode } from '../src/content';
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
});
