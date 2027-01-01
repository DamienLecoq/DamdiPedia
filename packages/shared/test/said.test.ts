import { describe, expect, it } from 'vitest';
import { followLines, lineAbout, lineAt, moveMoment, type SaidLine } from '../src';

/** A line every five seconds. */
function lines(...texts: string[]): SaidLine[] {
  return texts.map((text, index) => ({ start_s: index * 5, text }));
}

const about = (text: string, weight = 1) => [{ text, weight }];

describe('the line where something is said', () => {
  it('is the one its words are in, not the beginning of the moment', () => {
    const said = lines(
      'Bonjour et bienvenue dans cette leçon.',
      'On continue avec les salutations.',
      'Le soir, on dit konbanwa.',
      'Et avant de dormir, oyasumi.',
    );
    expect(lineAbout(said, about('Que dit-on le soir ? Konbanwa'))?.start_s).toBe(10);
    expect(lineAbout(said, about('OYASUMI'))?.start_s).toBe(15);
  });

  it('is where the explanation begins, when it runs over the lines that follow', () => {
    const said = [
      { start_s: 0, text: 'On a vu les voyelles.' },
      { start_s: 30, text: 'Passons à la particule.' },
      { start_s: 32, text: 'Elle marque' },
      { start_s: 33, text: 'le thème de la phrase.' },
      { start_s: 60, text: 'Voilà pour le thème.' },
    ];
    const clue = about('La particule marque le thème de la phrase');
    expect(lineAbout(said, clue)?.start_s).toBe(30);
    // Said long after, it is another sentence: the line that says the most.
    const apart = said.map((line, index) => ({ ...line, start_s: index * 30 }));
    expect(lineAbout(apart, clue)?.start_s).toBe(90);
  });

  it('is the first one, should the same thing be said twice', () => {
    const said = lines('Bonjour.', 'Le chat se dit neko.', 'Le reste vient.', 'Un chat, neko.');
    const far = said.map((line, index) => ({ ...line, start_s: index * 60 }));
    expect(lineAbout(far, about('neko'))?.start_s).toBe(60);
  });

  it('gives more weight to the answer than to the words of the question', () => {
    const far = [
      { start_s: 0, text: 'On dit inu pour le chien.' },
      { start_s: 60, text: 'Et neko, le chat.' },
    ];
    const question = 'Comment dit-on le chat ?';
    const clues = (weight: number) => [
      { text: 'neko', weight },
      { text: question, weight: 1 },
    ];
    expect(lineAbout(far, clues(3))?.start_s).toBe(60);
    expect(lineAbout(far, clues(1))?.start_s).toBe(0);
  });

  it('listens to a rare word before those found everywhere', () => {
    const far = [
      { start_s: 0, text: 'Dans la phrase.' },
      { start_s: 60, text: 'La phrase, et wa.' },
      { start_s: 120, text: 'Dans la phrase encore.' },
    ];
    // As many words in common with the first two lines: « wa » is said once only.
    expect(lineAbout(far, about('dans la phrase, wa'))?.start_s).toBe(60);
  });

  it('reads the signs one by one, without mixing those that look alike', () => {
    const far = [
      { start_s: 0, text: 'D’abord か, puis き.' },
      { start_s: 60, text: 'Avec deux traits : が.' },
      { start_s: 120, text: '猫が寝る veut dire : le chat dort.' },
    ];
    expect(lineAbout(far, about('か'))?.start_s).toBe(0);
    expect(lineAbout(far, about('が'))?.start_s).toBe(60);
    // A word of two signs in a sentence without spaces.
    expect(lineAbout(far, about('寝る'))?.start_s).toBe(120);
  });

  it('does not stop at an accent or a capital', () => {
    const far = [
      { start_s: 0, text: 'Bienvenue.' },
      { start_s: 60, text: 'Le THÈME de la phrase.' },
    ];
    expect(lineAbout(far, about('theme'))?.start_s).toBe(60);
  });

  it('is the beginning of the moment when nothing is in common, and none without a line', () => {
    expect(lineAbout(lines('Bonjour.', 'Au revoir.'), about('neko'))?.start_s).toBe(0);
    expect(lineAbout(lines('Bonjour.', 'Au revoir.'), [])?.start_s).toBe(0);
    expect(lineAbout([], about('neko'))).toBeNull();
  });
});

describe('a transcript made again', () => {
  const at = (...said: [number, string][]): SaidLine[] =>
    said.map(([start_s, text]) => ({ start_s, text }));

  it('finds each line again, cut and timed otherwise, in the order they are said', () => {
    const before = at(
      [0, 'Bonjour et bienvenue.'],
      [62, 'Le matin, on dit ohayo.'],
      [70, 'On répète : ohayo.'],
      [90, 'Le soir, on dit konbanwa.'],
      [101, 'On répète : konbanwa.'],
      [185, 'Encore une fois : ohayo.'],
    );
    const after = at(
      [1, 'Bonjour et bienvenue.'],
      [48.5, 'Le matin, on dit ohayo. On répète : ohayo.'],
      [80, 'Le soir,'],
      [82, 'on dit konbanwa.'],
      [88, 'On répète : konbanwa.'],
      [150, 'Encore une fois : ohayo.'],
    );
    expect(followLines(before, after)).toEqual([
      { from_s: 0, to_s: 1 },
      { from_s: 62, to_s: 48.5 },
      { from_s: 70, to_s: 48.5 },
      { from_s: 90, to_s: 80 },
      { from_s: 101, to_s: 88 },
      // Said many times: the last one, not the first that looks like it.
      { from_s: 185, to_s: 150 },
    ]);
  });

  it('places the lines together, not each where it alone looks best', () => {
    const before = at(
      [0, 'Bonjour à tous.'],
      [20, 'On apprend les voyelles.'],
      [40, 'Bonjour à tous ceux qui arrivent, au revoir.'],
    );
    const after = at(
      [0, 'Bonjour à tous ceux qui arrivent.'],
      [18, 'On apprend les voyelles.'],
      [36, 'Et au revoir, à bientôt.'],
    );
    expect(followLines(before, after).map((move) => move.to_s)).toEqual([0, 18, 36]);
  });

  it('moves a line it does not find as much as the one before, never before the beginning', () => {
    const before = at(
      [6, 'Musique.'],
      [40, 'Voici les voyelles.'],
      // A word or two in common do not make it the same line.
      [60, 'Tout autre chose que les voyelles, à écouter encore deux fois.'],
      [200, 'À bientôt.'],
    );
    const after = at([30, 'Voici les voyelles.'], [44, 'Rien de pareil ici.'], [180, 'À bientôt.']);
    expect(followLines(before, after).map((move) => move.to_s)).toEqual([0, 30, 50, 180]);
  });

  it('leaves the times as they were when nothing is found again', () => {
    const before = at([5, 'Ohayo.'], [20, 'Konbanwa.']);
    const same = [
      { from_s: 5, to_s: 5 },
      { from_s: 20, to_s: 20 },
    ];
    expect(followLines(before, [])).toEqual(same);
    expect(followLines(before, at([2, 'おはよう'], [14, 'こんばんは']))).toEqual(same);
    expect(followLines([], at([2, 'おはよう']))).toEqual([]);
  });

  it('looks for a line near its time only', () => {
    const before = at([1000, 'Ohayo.']);
    expect(followLines(before, at([900, 'Ohayo.']))[0]?.to_s).toBe(900);
    expect(followLines(before, at([1030, 'Ohayo.']))[0]?.to_s).toBe(1030);
    expect(followLines(before, at([700, 'Ohayo.']))[0]?.to_s).toBe(1000);
    expect(followLines(before, at([1100, 'Ohayo.']))[0]?.to_s).toBe(1000);
  });

  it('moves a moment with the line it falls in', () => {
    const moves = [
      { from_s: 60, to_s: 48.6 },
      { from_s: 75.7, to_s: 70 },
    ];
    expect(moveMoment(moves, 60)).toBe(48.6);
    expect(moveMoment(moves, 74)).toBe(48.6);
    // A thing to know keeps whole seconds: 75 is the line of 75.7.
    expect(moveMoment(moves, 75)).toBe(70);
    expect(moveMoment(moves, 75.7)).toBe(70);
    expect(moveMoment(moves, 10)).toBe(10);
    expect(moveMoment([], 10)).toBe(10);
  });
});

describe('the line a moment falls in', () => {
  it('is the last one begun, the one of its second when a link lost the rest', () => {
    const said = [{ start_s: 2 }, { start_s: 385.7 }, { start_s: 386.2 }, { start_s: 400 }];
    expect(lineAt(said, 385.7)).toBe(1);
    expect(lineAt(said, 385)).toBe(1);
    expect(lineAt(said, 399.9)).toBe(2);
    expect(lineAt(said, 5000)).toBe(3);
    expect(lineAt(said, 1)).toBe(-1);
    expect(lineAt([], 1)).toBe(-1);
  });
});
