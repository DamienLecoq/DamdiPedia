import data from './chord-shapes.json';

/**
 * Where the fingers go for a chord (spec 10.4): the first position of each chord of the
 * chords-db base (MIT, see chord-shapes.json), looked up by name.
 */
export interface ChordShape {
  /** Per string, low E first: the fret from `baseFret` (0 open), or null when not played. */
  frets: (number | null)[];
  fingers: number[];
  baseFret: number;
  /** Frets (from `baseFret`) barred by one finger. */
  barres: number[];
}

const SHAPES: Record<string, Record<string, string> | undefined> = data.shapes;

/** Roots as the base names them. */
const ROOTS: Record<string, string> = {
  C: 'C',
  'C#': 'C#',
  Db: 'C#',
  D: 'D',
  'D#': 'Eb',
  Eb: 'Eb',
  E: 'E',
  F: 'F',
  'F#': 'F#',
  Gb: 'F#',
  G: 'G',
  'G#': 'Ab',
  Ab: 'Ab',
  A: 'A',
  'A#': 'Bb',
  Bb: 'Bb',
  B: 'B',
  Cb: 'B',
  'E#': 'F',
  Fb: 'E',
  'B#': 'C',
};

/** Other ways of writing what follows the root, as the base writes them. */
const SUFFIXES: Record<string, string> = {
  '': 'major',
  M: 'major',
  maj: 'major',
  m: 'minor',
  min: 'minor',
  '-': 'minor',
  M7: 'maj7',
  Δ: 'maj7',
  Δ7: 'maj7',
  '-7': 'm7',
  min7: 'm7',
  ø: 'm7b5',
  ø7: 'm7b5',
  '°': 'dim',
  '°7': 'dim7',
  '+': 'aug',
  sus: 'sus4',
  '7sus': '7sus4',
  add2: 'add9',
  '2': 'sus2',
  mM7: 'mmaj7',
  mmaj7: 'mmaj7',
};

function readShape(text: string): ChordShape {
  const [frets = '', fingers = '', base = '1', barres = ''] = text.split(' ');
  return {
    frets: [...frets].map((char) => (char === 'x' ? null : parseInt(char, 36))),
    fingers: [...fingers].map(Number),
    baseFret: Number(base) || 1,
    barres: barres === '' ? [] : barres.split(',').map(Number),
  };
}

/** The shape of a chord written "Em7", "F#m", "Cadd9", "D/F#"…; null when unknown. */
export function chordShape(name: string): ChordShape | null {
  const match = /^([A-G])(#|♯|b|♭)?(.*)$/.exec(name.trim());
  if (!match) return null;
  const accidental = match[2] === '♯' ? '#' : match[2] === '♭' ? 'b' : (match[2] ?? '');
  const root = ROOTS[`${match[1] ?? ''}${accidental}`];
  const chords = root ? SHAPES[root] : undefined;
  if (!chords) return null;
  const rest = (match[3] ?? '').replace(/[()]/g, '');
  const candidates = [rest, SUFFIXES[rest] ?? ''];
  // A bass the base does not know: the chord without it.
  const slash = rest.indexOf('/');
  if (slash >= 0) {
    const head = rest.slice(0, slash);
    candidates.push(head, SUFFIXES[head] ?? '');
  }
  for (const suffix of candidates) {
    const found = suffix ? chords[suffix] : undefined;
    if (found) return readShape(found);
  }
  return null;
}
