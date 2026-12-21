import { describe, expect, it } from 'vitest';
import { readTranscribeAnswer, transcribePrompt } from '../src/transcribe/transcribe';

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
