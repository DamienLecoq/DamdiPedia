import { encodeWav, mixDown, TRANSCRIBE_SAMPLE_RATE } from '@damdipedia/shared';

/** The browser could not decode the sound of a chunk. */
export class SoundError extends Error {
  constructor() {
    super('sound not decoded');
    this.name = 'SoundError';
  }
}

/**
 * A chunk of compressed sound (AAC in ADTS, or MP3) as the AI hears it best: decoded by the
 * browser, at 16 kHz, in one channel, written as a WAV, whose length is exact (see
 * TRANSCRIBE_SAMPLE_RATE). Ten minutes weigh 19 MB.
 */
export async function toWav(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  let sound: AudioBuffer;
  try {
    // Decoding resamples to the context's rate.
    const context = new OfflineAudioContext(1, 1, TRANSCRIBE_SAMPLE_RATE);
    sound = await context.decodeAudioData(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
  } catch {
    throw new SoundError();
  }
  const channels = Array.from({ length: sound.numberOfChannels }, (_, index) =>
    sound.getChannelData(index),
  );
  return encodeWav(mixDown(channels), sound.sampleRate);
}
