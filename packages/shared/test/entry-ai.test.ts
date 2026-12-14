import { describe, expect, it } from 'vitest';
import {
  aiPreferencesSchema,
  blocksToDoc,
  docToText,
  rewriteBlocker,
  textToDoc,
  validationPolicySchema,
} from '../src';

describe('rewriting', () => {
  it('turns the rewritten blocks into a document, lists and quotes grouped', () => {
    const doc = blocksToDoc([
      { kind: 'title', text: 'Wonderwall' },
      { kind: 'paragraph', text: 'Capo en case 2.' },
      { kind: 'bullet', text: 'Intro' },
      { kind: 'bullet', text: 'Couplet\nRefrain' },
      { kind: 'numbered', text: 'Lent' },
      { kind: 'subtitle', text: 'À revoir' },
      { kind: 'quote', text: 'Ça sonne faux' },
      { kind: 'quote', text: 'sans capo' },
      { kind: 'paragraph', text: '  ' },
    ]);
    expect(doc.content?.map((node) => node.type)).toEqual([
      'heading',
      'paragraph',
      'bulletList',
      'orderedList',
      'heading',
      'blockquote',
    ]);
    expect(doc.content?.[0]?.attrs).toEqual({ level: 2 });
    expect(doc.content?.[4]?.attrs).toEqual({ level: 3 });
    expect(doc.content?.[2]?.content).toHaveLength(3);
    expect(doc.content?.[5]?.content).toHaveLength(2);
    expect(rewriteBlocker(doc)).toBeNull();
    expect(docToText(doc)).toContain('Capo en case 2.');
  });

  it('rewrites plain texts of a reasonable length only', () => {
    expect(rewriteBlocker(null)).toBe('empty');
    expect(rewriteBlocker(textToDoc('   '))).toBe('empty');
    expect(rewriteBlocker(textToDoc('capo 2'))).toBe('too_short');
    expect(rewriteBlocker(textToDoc('x'.repeat(6001)))).toBe('too_long');
    expect(rewriteBlocker(textToDoc('jouer avec capo 2 sinon ça sonne faux'))).toBeNull();
    const withCode = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'jouer avec capo 2 sinon faux' }] },
        { type: 'codeBlock', content: [{ type: 'text', text: 'npm test' }] },
      ],
    };
    expect(rewriteBlocker(withCode)).toBe('rich');
  });
});

describe('AI settings', () => {
  it('reads what is missing or unknown as "to validate"', () => {
    expect(validationPolicySchema.parse({})).toEqual({
      create_entry: 'confirm',
      update_entry: 'confirm',
      link: 'confirm',
      rewrite_entry: {},
    });
    expect(
      validationPolicySchema.parse({
        create_entry: 'auto',
        link: 'always',
        rewrite_entry: { a: 'auto', b: 'sometimes' },
      }),
    ).toEqual({
      create_entry: 'auto',
      update_entry: 'confirm',
      link: 'confirm',
      rewrite_entry: { a: 'auto', b: 'confirm' },
    });
    expect(validationPolicySchema.parse('nonsense').create_entry).toBe('confirm');
    expect(aiPreferencesSchema.parse({ enrich_off: 'x' })).toEqual({ enrich_off: [] });
    expect(aiPreferencesSchema.parse(null)).toEqual({ enrich_off: [] });
  });
});
