/**
 * The notes of a chord from its name ("Em7", "F#m", "Cadd9", "D/F#"), as pitch classes (0 = C):
 * what the keyboard and ukulele diagrams of the Notation block show (spec 10.4). Guitar diagrams
 * come from a base of positions instead (chords.ts).
 */

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Intervals above the root, in semitones, by the way a chord is written after its root. */
const INTERVALS: Record<string, number[]> = {
  '': [0, 4, 7],
  M: [0, 4, 7],
  maj: [0, 4, 7],
  m: [0, 3, 7],
  min: [0, 3, 7],
  '-': [0, 3, 7],
  '5': [0, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  M7: [0, 4, 7, 11],
  Δ: [0, 4, 7, 11],
  Δ7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  min7: [0, 3, 7, 10],
  '-7': [0, 3, 7, 10],
  mmaj7: [0, 3, 7, 11],
  mM7: [0, 3, 7, 11],
  m7b5: [0, 3, 6, 10],
  ø: [0, 3, 6, 10],
  ø7: [0, 3, 6, 10],
  dim: [0, 3, 6],
  '°': [0, 3, 6],
  dim7: [0, 3, 6, 9],
  '°7': [0, 3, 6, 9],
  aug: [0, 4, 8],
  '+': [0, 4, 8],
  sus2: [0, 2, 7],
  '2': [0, 2, 7],
  sus4: [0, 5, 7],
  sus: [0, 5, 7],
  '7sus4': [0, 5, 7, 10],
  '7sus': [0, 5, 7, 10],
  add9: [0, 4, 7, 14],
  add2: [0, 2, 4, 7],
  madd9: [0, 3, 7, 14],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  '7b9': [0, 4, 7, 10, 13],
  '7#9': [0, 4, 7, 10, 15],
  '11': [0, 4, 7, 10, 14, 17],
  m11: [0, 3, 7, 10, 14, 17],
  '13': [0, 4, 7, 10, 14, 21],
};

export interface ChordNotes {
  /** The root, a pitch class. */
  root: number;
  /** Semitones above the root, in order: 14 is the ninth, an octave above the second. */
  intervals: number[];
  /** A bass other than the root ("D/F#"), a pitch class. */
  bass: number | null;
}

function pitchClass(letter: string, accidental: string): number | null {
  const base = LETTERS[letter];
  if (base === undefined) return null;
  const shift =
    accidental === '#' || accidental === '♯'
      ? 1
      : accidental === 'b' || accidental === '♭'
        ? -1
        : 0;
  return (base + shift + 12) % 12;
}

/** The notes of a chord; null when its name is not one this reads. */
export function chordNotes(name: string): ChordNotes | null {
  const match = /^([A-G])(#|♯|b|♭)?([^/]*)(?:\/([A-G])(#|♯|b|♭)?)?$/.exec(name.trim());
  if (!match) return null;
  const root = pitchClass(match[1] ?? '', match[2] ?? '');
  const intervals = INTERVALS[(match[3] ?? '').replace(/[()]/g, '')];
  if (root === null || !intervals) return null;
  const bass = match[4] ? pitchClass(match[4], match[5] ?? '') : null;
  return { root, intervals, bass: bass === root ? null : bass };
}

/** The pitch classes of a chord, each once, its bass first when it has one. */
export function chordPitchClasses(notes: ChordNotes): number[] {
  const classes = notes.intervals.map((interval) => (notes.root + interval) % 12);
  return [...new Set(notes.bass === null ? classes : [notes.bass, ...classes])];
}
