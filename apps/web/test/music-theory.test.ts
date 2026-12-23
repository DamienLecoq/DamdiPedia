import { describe, expect, it } from 'vitest';
import { chordNotes, chordPitchClasses } from '../src/music/theory';
import { ukuleleShape } from '../src/music/ukulele';

describe('chord notes', () => {
  it('reads the root, the kind and the bass of a chord', () => {
    expect(chordNotes('Em7')).toEqual({ root: 4, intervals: [0, 3, 7, 10], bass: null });
    expect(chordNotes('F#m')).toEqual({ root: 6, intervals: [0, 3, 7], bass: null });
    const slash = chordNotes('D/F#');
    expect(slash && chordPitchClasses(slash)).toEqual([6, 2, 9]);
    expect(chordNotes('H7')).toBeNull();
    expect(chordNotes('Cwhatever')).toBeNull();
  });
});

describe('ukulele shapes', () => {
  it('finds the usual first-position shapes', () => {
    expect(ukuleleShape('C')?.frets).toEqual([0, 0, 0, 3]);
    expect(ukuleleShape('Am')?.frets).toEqual([2, 0, 0, 0]);
    expect(ukuleleShape('F')?.frets).toEqual([2, 0, 1, 0]);
    expect(ukuleleShape('G')?.frets).toEqual([0, 2, 3, 2]);
    expect(ukuleleShape('G7')?.frets).toEqual([0, 2, 1, 2]);
    expect(ukuleleShape('Dm')?.frets).toEqual([2, 2, 1, 0]);
  });

  it('knows when a name is not a chord', () => {
    expect(ukuleleShape('Bbm7')).not.toBeNull();
    expect(ukuleleShape('Zm')).toBeNull();
  });
});
