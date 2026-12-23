import { describe, expect, it } from 'vitest';
import { chordShape } from '../src/music/chords';

describe('chordShape', () => {
  it('finds the chords of Wonderwall (annex A3)', () => {
    expect(chordShape('Dsus4')).toMatchObject({ frets: [null, null, 0, 2, 3, 3], baseFret: 1 });
    expect(chordShape('A7sus4')?.frets).toEqual([null, 0, 2, 0, 3, 0]);
    expect(chordShape('Cadd9')?.frets).toEqual([null, 3, 2, 0, 3, 0]);
    expect(chordShape('Em7')).not.toBeNull();
    expect(chordShape('G')).not.toBeNull();
  });

  it('reads other spellings: flats, sharps, minor, major seventh, a bass', () => {
    expect(chordShape('F')).toMatchObject({ barres: [1] });
    expect(chordShape('Gb')).toEqual(chordShape('F#'));
    expect(chordShape('A#m')).toEqual(chordShape('Bbm'));
    expect(chordShape('CM7')).toEqual(chordShape('Cmaj7'));
    expect(chordShape('D/F#')).not.toBeNull();
    // A bass the base does not know: the chord without it.
    expect(chordShape('E/C')).toEqual(chordShape('E'));
  });

  it('knows nothing of what is not a chord', () => {
    expect(chordShape('H7')).toBeNull();
    expect(chordShape('Cxyz')).toBeNull();
  });
});
