/**
 * Songs (spec 10.3, 10.4, annex A3): chord names, strum patterns and the song grid. A "chords"
 * field holds the names as text ("Em7 G Dsus4"), a "strum" field the pattern as symbols
 * ("↓ ↓↑ ↑↓↑"): both stay readable everywhere text is (search, export, the AI).
 */

/** A chord name: a root (A to G, with ♯ or ♭), then what makes it (m, 7, sus4, add9, /G…). */
const CHORD_NAME = /^[A-G](?:#|♯|b|♭)?[a-zA-Z0-9#♯♭+°ø()/-]{0,12}$/;

export function isChordName(text: string): boolean {
  return CHORD_NAME.test(text);
}

/** The chord names of a text, in order, each once: "Em7, G - Dsus4" gives Em7, G, Dsus4. */
export function chordNames(text: string): string[] {
  const names = text
    .split(/[\s,;|]+/)
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== '-' && isChordName(part));
  return [...new Set(names)];
}

/** A stroke of a strum pattern: down, up, a rest, a muted strum. */
export type Stroke = 'down' | 'up' | 'rest' | 'muted';

export const STROKE_SYMBOLS: Record<Stroke, string> = {
  down: '↓',
  up: '↑',
  rest: '·',
  muted: '✕',
};

const STROKE_OF: Record<string, Stroke> = {
  '↓': 'down',
  d: 'down',
  b: 'down',
  v: 'down',
  '↑': 'up',
  u: 'up',
  h: 'up',
  '^': 'up',
  '·': 'rest',
  '.': 'rest',
  '-': 'rest',
  _: 'rest',
  '0': 'rest',
  '✕': 'muted',
  x: 'muted',
  '×': 'muted',
};

/**
 * The strokes of a pattern, in beats: "D DU UDU", "↓ ↓↑ ↑↓↑" or "b bh hbh" give the same three
 * beats. Null when something else is written.
 */
export function strumBeats(text: string): Stroke[][] | null {
  const beats = text
    .trim()
    .split(/\s+/)
    .filter((beat) => beat !== '');
  if (beats.length === 0) return null;
  const read: Stroke[][] = [];
  for (const beat of beats) {
    const strokes: Stroke[] = [];
    for (const char of beat.toLowerCase()) {
      const stroke = STROKE_OF[char];
      if (!stroke) return null;
      strokes.push(stroke);
    }
    read.push(strokes);
  }
  return read;
}

/** A pattern written with the app's symbols, or null when it cannot be read. */
export function normalizeStrum(text: string): string | null {
  const beats = strumBeats(text);
  if (!beats) return null;
  return beats.map((beat) => beat.map((stroke) => STROKE_SYMBOLS[stroke]).join('')).join(' ');
}

/** A section of a song grid: its name, its chords, how many times, its lyrics. */
export interface SongSection {
  name: string;
  chords: string;
  repeat: number;
  lyrics: string;
}

export const MAX_SONG_SECTIONS = 30;
export const MAX_REPEAT = 16;

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

/** The sections of a stored song grid; what does not fit is read as empty, not dropped. */
export function readSongSections(raw: unknown): SongSection[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_SONG_SECTIONS).flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return [];
    const section = item as Record<string, unknown>;
    const repeat = typeof section.repeat === 'number' ? Math.round(section.repeat) : 1;
    return [
      {
        name: text(section.name, 60),
        chords: text(section.chords, 500),
        repeat: Math.min(MAX_REPEAT, Math.max(1, repeat)),
        lyrics: text(section.lyrics, 5000),
      },
    ];
  });
}

/** "Couplet ×2 : Em7 G Dsus4", the heading line of a section as text. */
export function sectionLine(section: SongSection): string {
  const name = section.name.trim() || 'Section';
  const repeat = section.repeat > 1 ? ` ×${section.repeat}` : '';
  const chords = section.chords.trim();
  return chords ? `${name}${repeat} : ${chords}` : `${name}${repeat}`;
}
