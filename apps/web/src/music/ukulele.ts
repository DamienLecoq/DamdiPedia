import type { ChordShape } from './chords';
import { chordNotes } from './theory';

/** The open strings of a ukulele, G C E A (G above C), as pitch classes. */
const STRINGS = [7, 0, 4, 9];
const MAX_FRET = 7;

/**
 * Where the fingers go for a chord on a ukulele: no base of positions as for the guitar, but the
 * easiest shape found among all of them, every string played. Each string sounds a note of the
 * chord, and all its notes sound (a fifth left out of a chord of five notes or more); the lower
 * and the closer together the frets, the better, open strings first. Null when no shape fits.
 */
export function ukuleleShape(name: string): ChordShape | null {
  const notes = chordNotes(name);
  if (!notes) return null;
  const tones = [...new Set(notes.intervals.map((interval) => (notes.root + interval) % 12))];
  let required = tones;
  if (required.length > STRINGS.length) {
    required = tones.filter((tone) => tone !== (notes.root + 7) % 12).slice(0, STRINGS.length);
  }

  let best: { frets: number[]; cost: number } | null = null;
  const frets = [0, 0, 0, 0];
  const search = (string: number) => {
    if (string === STRINGS.length) {
      const sounding = new Set(frets.map((fret, at) => ((STRINGS[at] ?? 0) + fret) % 12));
      if (!required.every((tone) => sounding.has(tone))) return;
      const pressed = frets.filter((fret) => fret > 0);
      const high = Math.max(0, ...pressed);
      const low = pressed.length > 0 ? Math.min(...pressed) : 0;
      if (high - low > 3) return;
      const cost = high * 4 + (high - low) + pressed.length;
      if (!best || cost < best.cost) best = { frets: [...frets], cost };
      return;
    }
    for (let fret = 0; fret <= MAX_FRET; fret += 1) {
      if (!tones.includes(((STRINGS[string] ?? 0) + fret) % 12)) continue;
      frets[string] = fret;
      search(string + 1);
    }
  };
  search(0);
  const found = best as { frets: number[]; cost: number } | null;
  if (!found) return null;

  const high = Math.max(...found.frets);
  const pressed = found.frets.filter((fret) => fret > 0);
  // Beyond the fourth fret, the diagram starts at the lowest fret pressed.
  const baseFret = high > 4 ? Math.min(...pressed) : 1;
  return {
    frets: found.frets.map((fret) => (fret === 0 ? 0 : fret - baseFret + 1)),
    fingers: [],
    baseFret,
    barres: [],
  };
}
