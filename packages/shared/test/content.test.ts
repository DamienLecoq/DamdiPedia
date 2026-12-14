import { describe, expect, it } from 'vitest';
import { docToText, mentionedIds, textToDoc } from '../src/content';

const paragraph = (...text: string[]) => ({
  type: 'paragraph',
  content: text.map((value) => ({ type: 'text', text: value })),
});

describe('docToText', () => {
  it('puts one block per line and joins inline text', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Grattage' }] },
        paragraph('↓ ↓↑ ', 'à 87 bpm'),
        { type: 'paragraph' },
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [paragraph('Em7')] },
            { type: 'listItem', content: [paragraph('G')] },
          ],
        },
      ],
    };
    expect(docToText(doc)).toBe('Grattage\n↓ ↓↑ à 87 bpm\nEm7\nG');
  });

  it('reads tables row by row and keeps code and breaks', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableHeader', content: [paragraph('Kana')] },
                { type: 'tableHeader', content: [paragraph('Romaji')] },
              ],
            },
            {
              type: 'tableRow',
              content: [
                { type: 'tableCell', content: [paragraph('ア')] },
                { type: 'tableCell', content: [paragraph('a')] },
              ],
            },
          ],
        },
        { type: 'codeBlock', content: [{ type: 'text', text: 'Print("ok")' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'ligne 1' },
            { type: 'hardBreak' },
            { type: 'text', text: 'ligne 2' },
          ],
        },
      ],
    };
    expect(docToText(doc)).toBe('Kana | Romaji\nア | a\nPrint("ok")\nligne 1\nligne 2');
  });

  it('uses the label of mentions and survives anything else', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Voir ' },
            { type: 'mention', attrs: { id: 'x', label: 'Wonderwall' } },
          ],
        },
      ],
    };
    expect(docToText(doc)).toBe('Voir Wonderwall');
    expect(docToText(null)).toBe('');
    expect(docToText('texte')).toBe('');
    expect(docToText({ type: 'doc', content: [null, 3, paragraph('ok')] })).toBe('ok');
  });
});

describe('textToDoc', () => {
  it('makes one paragraph per non-empty line, as the database files a capture', () => {
    const doc = textToDoc('  Séance de 45 min.\r\n\r\nWonderwall en entier.  \n');
    expect(doc).toEqual({
      type: 'doc',
      content: [paragraph('Séance de 45 min.'), paragraph('Wonderwall en entier.')],
    });
    expect(docToText(doc)).toBe('Séance de 45 min.\nWonderwall en entier.');
  });

  it('gives an empty document for blank text', () => {
    expect(textToDoc(' \n\t\n')).toEqual({ type: 'doc', content: [] });
  });
});

describe('mentionedIds', () => {
  const A = 'AAAAAAAA-0000-4000-8000-000000000001';
  const B = 'bbbbbbbb-0000-4000-8000-000000000002';
  const mention = (id: unknown) => ({ type: 'mention', attrs: { id, label: 'x' } });

  it('lists each entry a document mentions once, in order, nested ones included', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [mention(A), { type: 'text', text: ' et ' }, mention(B)] },
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [mention(A)] }] }],
        },
      ],
    };
    expect(mentionedIds(doc)).toEqual([A.toLowerCase(), B]);
  });

  it('ignores what is not an entry id', () => {
    const doc = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [mention('x'), mention(3)] }],
    };
    expect(mentionedIds(doc)).toEqual([]);
    expect(mentionedIds(null)).toEqual([]);
    expect(mentionedIds('texte')).toEqual([]);
  });
});
