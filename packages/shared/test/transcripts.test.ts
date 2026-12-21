import { describe, expect, it } from 'vitest';
import { formatClock, parseClock, recordingKind } from '../src/transcripts';

describe('transcripts', () => {
  it('reads the times the AI writes', () => {
    expect(parseClock('00:00')).toBe(0);
    expect(parseClock('12:34')).toBe(754);
    expect(parseClock(' 1:02:03 ')).toBe(3723);
    expect(parseClock('75')).toBe(75);
    expect(parseClock('01:02.5')).toBe(62.5);
    expect(parseClock('01:02,5')).toBe(62.5);
    for (const wrong of ['', 'abc', '1:75', '1:2:3:4', '1.5:20', '-1:00']) {
      expect(parseClock(wrong)).toBeNull();
    }
  });

  it('writes times as a player shows them', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(754.9)).toBe('12:34');
    expect(formatClock(3723)).toBe('1:02:03');
  });

  it('knows the recordings it transcribes by their name', () => {
    expect(recordingKind('Cours 3.MP4')).toBe('mp4');
    expect(recordingKind('cours.mov')).toBe('mp4');
    expect(recordingKind('podcast.m4a')).toBe('audio');
    expect(recordingKind('cours.mkv')).toBeNull();
    expect(recordingKind('cours.pdf')).toBeNull();
  });
});
