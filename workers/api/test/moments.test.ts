import { describe, expect, it } from 'vitest';
import { momentsOf } from '../src/coach/moments';

describe('the moments of a transcript', () => {
  it('gathers the lines up to a length, and keeps each with its time', () => {
    const segments = [
      { start_s: 2, end_s: 6, text: ' Bonjour. ' },
      { start_s: 6, end_s: 7, text: '   ' },
      { start_s: 7.5, end_s: 12, text: 'Voici la particule は.' },
      { start_s: 12, end_s: 20, text: 'Elle marque le thème.' },
    ];
    expect(momentsOf(segments, 31)).toEqual([
      {
        start_s: 2,
        text: 'Bonjour. Voici la particule は.',
        lines: [
          { start_s: 2, text: 'Bonjour.' },
          { start_s: 7.5, text: 'Voici la particule は.' },
        ],
      },
      {
        start_s: 12,
        text: 'Elle marque le thème.',
        lines: [{ start_s: 12, text: 'Elle marque le thème.' }],
      },
    ]);
    expect(momentsOf([], 100)).toEqual([]);
  });
});
