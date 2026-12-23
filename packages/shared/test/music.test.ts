import { describe, expect, it } from 'vitest';
import { docToText } from '../src/content';
import { docToMarkdown } from '../src/export';
import { fieldValueFromText } from '../src/librarian';
import {
  chordNames,
  normalizeStrum,
  readSongSections,
  sectionLine,
  strumBeats,
} from '../src/music';

describe('chord names', () => {
  it('reads the chords of a text, each once, in order', () => {
    expect(chordNames('Em7, G - Dsus4 | A7sus4 Cadd9 G')).toEqual([
      'Em7',
      'G',
      'Dsus4',
      'A7sus4',
      'Cadd9',
    ]);
    expect(chordNames('F#m Bb D/F# x2 couplet')).toEqual(['F#m', 'Bb', 'D/F#']);
  });
});

describe('strum patterns', () => {
  it('reads letters or arrows, beat by beat', () => {
    expect(normalizeStrum('D DU UDU')).toBe('↓ ↓↑ ↑↓↑');
    expect(normalizeStrum('b bh hbh')).toBe('↓ ↓↑ ↑↓↑');
    expect(normalizeStrum('↓ x.↑')).toBe('↓ ✕·↑');
    expect(strumBeats('↓ ↓↑')).toEqual([['down'], ['down', 'up']]);
  });

  it('refuses anything else', () => {
    expect(normalizeStrum('bas haut')).toBeNull();
    expect(normalizeStrum('  ')).toBeNull();
  });
});

describe('song grids', () => {
  const sections = [
    { name: 'Intro', chords: 'Em7 G Dsus4 A7sus4', repeat: 2, lyrics: '' },
    {
      name: 'Couplet',
      chords: 'Em7 G',
      repeat: 1,
      lyrics: 'Today is gonna be the day\nThat they’re gonna throw it back',
    },
  ];
  const doc = {
    type: 'doc',
    content: [
      { type: 'songGrid', attrs: { sections } },
      { type: 'tablature', content: [{ type: 'text', text: 'e|--0--|\nB|--3--|' }] },
    ],
  };

  it('reads stored sections, fixing what does not fit', () => {
    expect(readSongSections([{ name: 'Refrain', repeat: 40 }, 'pas une section'])).toEqual([
      { name: 'Refrain', chords: '', repeat: 16, lyrics: '' },
    ]);
    expect(readSongSections(null)).toEqual([]);
    expect(sectionLine({ name: '', chords: '', repeat: 1, lyrics: '' })).toBe('Section');
  });

  it('gives its text to the search, and its Markdown to the export', () => {
    expect(docToText(doc)).toBe(
      'Intro ×2 : Em7 G Dsus4 A7sus4\nCouplet : Em7 G\nToday is gonna be the day\nThat they’re gonna throw it back\ne|--0--|\nB|--3--|',
    );
    expect(docToMarkdown(doc)).toBe(
      '**Intro** ×2 : `Em7 G Dsus4 A7sus4`\n\n**Couplet** : `Em7 G`\n\nToday is gonna be the day  \nThat they’re gonna throw it back\n\n```\ne|--0--|\nB|--3--|\n```',
    );
  });
});

describe('the AI fills chords and strum patterns', () => {
  it('keeps the chords and a pattern it can read', () => {
    const chords = { key: 'accords', label: 'Accords', kind: 'chords' as const };
    const strum = { key: 'grattage', label: 'Grattage', kind: 'strum' as const };
    expect(fieldValueFromText(chords, 'Em7, G, Dsus4, A7sus4, Cadd9')).toBe(
      'Em7 G Dsus4 A7sus4 Cadd9',
    );
    expect(fieldValueFromText(chords, 'aucun accord')).toBeUndefined();
    expect(fieldValueFromText(strum, 'D DU UDU')).toBe('↓ ↓↑ ↑↓↑');
    expect(fieldValueFromText(strum, 'à la croche')).toBeUndefined();
  });
});
