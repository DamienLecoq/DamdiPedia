import { describe, expect, it } from 'vitest';
import {
  readTranscribeAnswer,
  readVideoAnswer,
  transcribePrompt,
  transcribeVideoPrompt,
} from '../src/transcribe/transcribe';

describe('readTranscribeAnswer', () => {
  const chunk = { startS: 600, durationS: 600 };

  it('moves the segments to the time of the recording, in order', () => {
    const answer = readTranscribeAnswer(
      {
        language: 'FR',
        segments: [
          { start: '00:12', end: '00:20', text: 'La ligne K : ka, ki, ku.' },
          { start: '00:00', end: '00:11.5', text: '  Bonjour   et bienvenue. ' },
          { start: '09:58', end: '10:40', text: 'À bientôt !' },
        ],
      },
      chunk,
    );
    expect(answer).toEqual({
      language: 'fr',
      segments: [
        { start_s: 600, end_s: 611.5, text: 'Bonjour et bienvenue.' },
        { start_s: 612, end_s: 620, text: 'La ligne K : ka, ki, ku.' },
        { start_s: 1198, end_s: 1200, text: 'À bientôt !' },
      ],
    });
  });

  it('keeps going when a time cannot be read, and drops a segment said twice in a row', () => {
    const answer = readTranscribeAnswer(
      {
        language: '',
        segments: [
          { start: '00:05', end: '00:09', text: 'Écrivez chaque caractère dix fois.' },
          { start: '00:09', end: '00:12', text: 'Écrivez chaque caractère dix fois.' },
          { start: 'vers la fin', end: '?', text: 'Et lisez-les à voix haute.' },
          { start: '00:30', end: '00:31', text: '   ' },
        ],
      },
      { startS: 0, durationS: 60 },
    );
    expect(answer.language).toBeNull();
    expect(answer.segments).toEqual([
      { start_s: 5, end_s: 9, text: 'Écrivez chaque caractère dix fois.' },
      { start_s: 9, end_s: 9, text: 'Et lisez-les à voix haute.' },
    ]);
  });

  it('refuses an answer of the wrong shape', () => {
    expect(() => readTranscribeAnswer({ segments: 'non' }, chunk)).toThrow();
  });

  it('tells the AI how long the chunk lasts, and the language of the course when known', () => {
    expect(transcribePrompt(599.4, null)).toBe('Cet extrait dure 10:00. Transcris-le.');
    expect(transcribePrompt(42, 'fr')).toBe(
      'Cet extrait dure 0:42. Le cours est surtout en « fr ». Transcris-le.',
    );
    expect(transcribePrompt(42, 'fr', 'Les hiragana')).toBe(
      'Cet extrait dure 0:42. Le cours porte sur « Les hiragana » : écris ses termes comme ce sujet les écrit. Le cours est surtout en « fr ». Transcris-le.',
    );
  });
});

describe('readVideoAnswer', () => {
  const stretch = { startS: 600, endS: 1200 };
  const answer = (...times: [string, string][]) => ({
    language: 'en',
    segments: times.map(([start, end], index) => ({ start, end, text: `Phrase ${index}.` })),
  });

  it('keeps the times from the start of the video, within the stretch', () => {
    expect(
      readVideoAnswer(answer(['9:58', '10:04'], ['15:00', '15:10'], ['20:30', '20:40']), stretch)
        .segments,
    ).toEqual([
      { start_s: 600, end_s: 604, text: 'Phrase 0.' },
      { start_s: 900, end_s: 910, text: 'Phrase 1.' },
      { start_s: 1200, end_s: 1200, text: 'Phrase 2.' },
    ]);
  });

  it('moves times counted from the start of the stretch, every one before it', () => {
    expect(readVideoAnswer(answer(['0:02', '0:06']), stretch).segments).toEqual([
      { start_s: 602, end_s: 606, text: 'Phrase 0.' },
    ]);
  });

  it('tells the AI which stretch to watch', () => {
    expect(transcribeVideoPrompt({ startS: 0, endS: 600 }, null, null)).toBe(
      'Regarde la vidéo du début jusqu’à 10:00. Transcris ce passage.'.replace('’', "'"),
    );
    expect(transcribeVideoPrompt({ startS: 3600, endS: 4200 }, 'ja', null)).toBe(
      'Regarde la vidéo de 1:00:00 à 1:10:00. Le cours est surtout en « ja ». Transcris ce passage.',
    );
  });
});
