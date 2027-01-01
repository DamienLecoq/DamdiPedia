import { describe, expect, it } from 'vitest';
import { youtubeVideosIn } from '../src/links';
import { youtubeMomentUrl } from '../src/playlist';
import {
  encodeWav,
  formatClock,
  mixDown,
  parseClock,
  recordingKind,
  transcribeVideoRequestSchema,
  videoStretches,
  videoStretchesDone,
} from '../src/transcripts';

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

  it('writes the sound as a WAV that says how long it lasts', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 2, 0.5]), 16_000);
    const view = new DataView(wav.buffer);
    const text = (offset: number) => String.fromCharCode(...wav.slice(offset, offset + 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(wav.length).toBe(44 + 10);
    expect(view.getUint32(4, true)).toBe(wav.length - 8);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000);
    expect(view.getUint32(40, true)).toBe(10);
    // Samples past ±1 are clipped.
    expect([0, 1, 2, 3, 4].map((index) => view.getInt16(44 + index * 2, true))).toEqual([
      0, 32767, -32768, 32767, 16383,
    ]);
  });

  it('mixes the channels into one', () => {
    expect([...mixDown([new Float32Array([1, 0]), new Float32Array([0, -1])])]).toEqual([
      0.5, -0.5,
    ]);
    const mono = new Float32Array([0.25]);
    expect(mixDown([mono])).toBe(mono);
    expect(mixDown([]).length).toBe(0);
  });
});

describe('transcripts of YouTube videos', () => {
  it('cuts a video in stretches of ten minutes, a last bit of a minute or less joining the one before', () => {
    expect(videoStretches(19)).toEqual([{ index: 0, startS: 0, endS: 19 }]);
    expect(videoStretches(640.2)).toEqual([{ index: 0, startS: 0, endS: 641 }]);
    expect(videoStretches(1300)).toEqual([
      { index: 0, startS: 0, endS: 600 },
      { index: 1, startS: 600, endS: 1200 },
      { index: 2, startS: 1200, endS: 1300 },
    ]);
    const stretches = videoStretches(1250);
    expect(stretches.map((stretch) => stretch.endS)).toEqual([600, 1250]);
    expect(videoStretchesDone(stretches, 0)).toBe(0);
    expect(videoStretchesDone(stretches, 600)).toBe(1);
    expect(videoStretchesDone(stretches, 1250)).toBe(2);
  });

  it('finds the videos of an entry, in its fields then its document, each once', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Revoir https://youtu.be/aaaaaaaaaa1 et ' },
            {
              type: 'text',
              text: 'la suite',
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'https://www.youtube.com/watch?v=aaaaaaaaaa2&t=3s' },
                },
              ],
            },
          ],
        },
      ],
    };
    expect(
      youtubeVideosIn(['https://www.youtube.com/watch?v=aaaaaaaaaa2', 3, null, 'texte'], doc),
    ).toEqual(['aaaaaaaaaa2', 'aaaaaaaaaa1']);
    expect(youtubeVideosIn([], null)).toEqual([]);
  });

  it('links a moment of a video a little before it, and takes stretches of at most eleven minutes', () => {
    const link = (seconds: number) => youtubeMomentUrl('aaaaaaaaaa1', seconds);
    expect(link(75.6)).toBe('https://www.youtube.com/watch?v=aaaaaaaaaa1&t=72s');
    expect(link(2.5)).toBe('https://www.youtube.com/watch?v=aaaaaaaaaa1&t=0s');
    const stretch = {
      video_id: 'aaaaaaaaaa1',
      start_s: 600,
      end_s: 1250,
      language: null,
      topic: null,
    };
    expect(transcribeVideoRequestSchema.safeParse(stretch).success).toBe(true);
    expect(transcribeVideoRequestSchema.safeParse({ ...stretch, end_s: 1300 }).success).toBe(false);
    expect(transcribeVideoRequestSchema.safeParse({ ...stretch, end_s: 600 }).success).toBe(false);
  });
});
