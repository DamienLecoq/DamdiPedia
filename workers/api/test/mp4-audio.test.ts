import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  audioChunkCount,
  audioChunks,
  Mp4AudioError,
  readMp4Audio,
  type ByteSource,
} from '@damdipedia/shared';

// Short recordings made with ffmpeg from a synthetic voice: AAC in a video MP4 (moov at the end),
// in an M4A (moov first), in a fragmented MP4 and in a MOV; MP3 in an MP4; Opus in an MP4; a video
// without sound.
function fixture(name: string): ByteSource & { reads: number } {
  const buffer = readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
  const source = {
    size: buffer.length,
    reads: 0,
    read: (offset: number, length: number) => {
      source.reads += 1;
      return Promise.resolve(new Uint8Array(buffer.subarray(offset, offset + length)));
    },
  };
  return source;
}

async function chunksOf(name: string, seconds: number) {
  const source = fixture(name);
  const audio = await readMp4Audio(source);
  const chunks = [];
  for await (const chunk of audioChunks(source, audio, seconds)) chunks.push(chunk);
  return { audio, chunks };
}

describe('readMp4Audio', () => {
  it.each([
    ['aac.mp4', 7, 1],
    ['aac.m4a', 4, 2],
    ['aac-frag.mp4', 7, 1],
    ['aac.mov', 7, 1],
  ])('finds the AAC sound of %s and its frames', async (name, frequencyIndex, channels) => {
    const audio = await readMp4Audio(fixture(name));
    expect(audio.mimeType).toBe('audio/aac');
    expect(audio.adts).toEqual({ profile: 1, frequencyIndex, channels });
    expect(audio.durationS).toBeGreaterThan(2.9);
    expect(audio.durationS).toBeLessThan(4.1);
    const { times, ends } = audio.frames;
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i]).toBeGreaterThanOrEqual(times[i - 1] ?? 0);
      expect(ends[i]).toBeGreaterThan(times[i] ?? 0);
    }
  });

  it('finds MP3 in an MP4', async () => {
    const audio = await readMp4Audio(fixture('mp3.mp4'));
    expect(audio.mimeType).toBe('audio/mpeg');
    expect(audio.adts).toBeNull();
    expect(audio.durationS).toBeCloseTo(3.05, 1);
  });

  it('says why a file cannot be read', async () => {
    const code = (name: string) =>
      readMp4Audio(fixture(name)).then(
        () => 'read',
        (error: unknown) => (error instanceof Mp4AudioError ? error.code : String(error)),
      );
    expect(await code('opus.mp4')).toBe('unsupported_audio');
    expect(await code('silent.mp4')).toBe('no_audio');

    const text = new TextEncoder().encode('%PDF-1.7 not a video at all, nothing to read here');
    const notMp4 = await readMp4Audio({
      size: text.length,
      read: (offset, length) => Promise.resolve(text.subarray(offset, offset + length)),
    }).catch((error: unknown) => error);
    expect(notMp4).toBeInstanceOf(Mp4AudioError);
    expect((notMp4 as Mp4AudioError).code).toBe('not_mp4');
  });
});

describe('audioChunks', () => {
  it('cuts the sound in chunks that play alone, with an ADTS header on each AAC frame', async () => {
    const { audio, chunks } = await chunksOf('aac.mp4', 1.5);
    expect(chunks.map((chunk) => chunk.index)).toEqual([0, 1, 2]);
    expect(audioChunkCount(audio, 1.5)).toBe(3);
    expect(chunks[0]?.startS).toBe(0);
    for (const chunk of chunks.slice(0, 2)) expect(chunk.durationS).toBeLessThanOrEqual(1.6);
    expect(chunks[1]?.startS).toBeCloseTo(chunks[0]?.durationS ?? 0, 5);

    const total = Array.from(audio.frames.sizes).reduce((sum, size) => sum + size + 7, 0);
    expect(chunks.reduce((sum, chunk) => sum + chunk.bytes.length, 0)).toBe(total);

    // Walking the headers of a chunk lands exactly on its end.
    for (const chunk of chunks) {
      let at = 0;
      while (at < chunk.bytes.length) {
        expect(chunk.bytes[at]).toBe(0xff);
        expect(chunk.bytes[at + 1]).toBe(0xf1);
        const length =
          (((chunk.bytes[at + 3] ?? 0) & 3) << 11) |
          ((chunk.bytes[at + 4] ?? 0) << 3) |
          ((chunk.bytes[at + 5] ?? 0) >> 5);
        expect(length).toBeGreaterThan(7);
        at += length;
      }
      expect(at).toBe(chunk.bytes.length);
    }
  });

  it('copies MP3 frames as they are', async () => {
    const { chunks } = await chunksOf('mp3.mp4', 10);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.bytes[0]).toBe(0xff);
    expect((chunks[0]?.bytes[1] ?? 0) & 0xe0).toBe(0xe0);
  });

  it('reads only the sound, frames that follow each other at once, and resumes at a chunk', async () => {
    const source = fixture('aac.m4a');
    const audio = await readMp4Audio(source);
    source.reads = 0;
    const resumed = [];
    for await (const chunk of audioChunks(source, audio, 1.5, 1)) resumed.push(chunk.index);
    expect(resumed).toEqual([1, 2]);
    // An audio-only file holds its frames in a few long runs.
    expect(source.reads).toBeLessThan(10);
  });
});
