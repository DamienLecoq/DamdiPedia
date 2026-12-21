/**
 * Reads the sound of an MP4 video (or an M4A, or a MOV) without decoding it (spec 8.8): the audio
 * frames are found in the file's tables and copied as they are, with the few bytes each needs to
 * be played alone (ADTS for AAC; nothing for MP3). Only the bytes of the sound are read: an hour of
 * video, a few gigabytes, costs a few tens of megabytes of reading, and the video is never sent.
 *
 * Plain and fragmented MP4 are read. The sound must be AAC (nearly every MP4) or MP3.
 */

/** A file read in parts: a Blob in the browser, a buffer in the tests. */
export interface ByteSource {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export type Mp4AudioErrorCode = 'not_mp4' | 'no_audio' | 'unsupported_audio';

export class Mp4AudioError extends Error {
  readonly code: Mp4AudioErrorCode;

  constructor(code: Mp4AudioErrorCode, message: string) {
    super(message);
    this.name = 'Mp4AudioError';
    this.code = code;
  }
}

export type AudioMime = 'audio/aac' | 'audio/mpeg';

export interface Mp4Audio {
  mimeType: AudioMime;
  /** From the first frame to the end of the last, in seconds. */
  durationS: number;
  /** For AAC: what each frame's ADTS header says. */
  adts: { profile: number; frequencyIndex: number; channels: number } | null;
  /** Each frame of sound: where it is in the file, its size, and when it starts (seconds). */
  frames: { offsets: Float64Array; sizes: Uint32Array; times: Float64Array; ends: Float64Array };
}

export interface AudioChunk {
  /** From 0. */
  index: number;
  /** When the chunk starts in the video, and how long it lasts, in seconds. */
  startS: number;
  durationS: number;
  /** A buffer of its own: bytes.buffer is the whole chunk. */
  bytes: Uint8Array<ArrayBuffer>;
}

/** The longest moov read: past this, the file is not a recording one would transcribe. */
const MAX_BOX_READ = 128 * 1024 * 1024;
/** The most bytes read at once, when frames sit next to each other. */
const MAX_RUN_READ = 4 * 1024 * 1024;
const ADTS_HEADER = 7;
const ADTS_MAX_FRAME = 8191;

const AAC_FREQUENCIES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

const TOP_LEVEL = new Set(['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pdin', 'uuid', 'styp']);

interface Box {
  type: string;
  /** Where its content starts, and where it ends (in the buffer it was read in). */
  start: number;
  end: number;
}

interface FileBox {
  type: string;
  offset: number;
  header: number;
  size: number;
}

function u8(data: Uint8Array, at: number): number {
  const value = data[at];
  if (value === undefined) throw new Mp4AudioError('not_mp4', 'MP4 tronqué');
  return value;
}

function u16(data: Uint8Array, at: number): number {
  return (u8(data, at) << 8) | u8(data, at + 1);
}

function u32(data: Uint8Array, at: number): number {
  return (
    ((u8(data, at) << 24) |
      (u8(data, at + 1) << 16) |
      (u8(data, at + 2) << 8) |
      u8(data, at + 3)) >>>
    0
  );
}

function i32(data: Uint8Array, at: number): number {
  return u32(data, at) | 0;
}

function u64(data: Uint8Array, at: number): number {
  return u32(data, at) * 2 ** 32 + u32(data, at + 4);
}

function fourcc(data: Uint8Array, at: number): string {
  return String.fromCharCode(u8(data, at), u8(data, at + 1), u8(data, at + 2), u8(data, at + 3));
}

/** The boxes inside [start, end) of a buffer. */
function children(data: Uint8Array, start: number, end: number): Box[] {
  const boxes: Box[] = [];
  let at = start;
  while (at + 8 <= end) {
    let size = u32(data, at);
    const type = fourcc(data, at + 4);
    let header = 8;
    if (size === 1) {
      size = u64(data, at + 8);
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) break;
    boxes.push({ type, start: at + header, end: at + size });
    at += size;
  }
  return boxes;
}

function child(data: Uint8Array, box: Box, type: string): Box | undefined {
  return children(data, box.start, box.end).find((found) => found.type === type);
}

function path(data: Uint8Array, box: Box, types: string[]): Box | undefined {
  let current: Box | undefined = box;
  for (const type of types) {
    if (!current) return undefined;
    current = child(data, current, type);
  }
  return current;
}

/** The boxes at the top of the file, read from their headers only. */
async function topBoxes(source: ByteSource): Promise<FileBox[]> {
  const boxes: FileBox[] = [];
  let offset = 0;
  while (offset + 8 <= source.size) {
    const head = await source.read(offset, Math.min(16, source.size - offset));
    let size = u32(head, 0);
    const type = fourcc(head, 4);
    let header = 8;
    if (size === 1) {
      size = u64(head, 8);
      header = 16;
    } else if (size === 0) {
      size = source.size - offset;
    }
    if (boxes.length === 0 && !TOP_LEVEL.has(type)) {
      throw new Mp4AudioError('not_mp4', 'Ce fichier n’est pas un MP4');
    }
    if (size < header) break;
    boxes.push({ type, offset, header, size: Math.min(size, source.size - offset) });
    offset += size;
  }
  return boxes;
}

async function readBox(source: ByteSource, box: FileBox): Promise<Uint8Array> {
  if (box.size > MAX_BOX_READ) throw new Mp4AudioError('not_mp4', 'MP4 illisible');
  return source.read(box.offset, box.size);
}

/** What the sample description says of the sound: the format, and for AAC its ADTS fields. */
interface AudioFormat {
  mimeType: AudioMime;
  adts: Mp4Audio['adts'];
}

class BitReader {
  private at = 0;
  private readonly data: Uint8Array;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  read(bits: number): number {
    let value = 0;
    for (let i = 0; i < bits; i += 1) {
      const byte = this.data[this.at >> 3];
      if (byte === undefined) throw new Mp4AudioError('unsupported_audio', 'AAC illisible');
      value = value * 2 + ((byte >> (7 - (this.at & 7))) & 1);
      this.at += 1;
    }
    return value;
  }
}

/** AudioSpecificConfig (ISO 14496-3): the profile, rate and channels of the AAC core. */
function aacFormat(config: Uint8Array): AudioFormat {
  const bits = new BitReader(config);
  const objectType = () => {
    const type = bits.read(5);
    return type === 31 ? 32 + bits.read(6) : type;
  };
  const frequency = () => {
    const index = bits.read(4);
    if (index !== 15) return index;
    const found = AAC_FREQUENCIES.indexOf(bits.read(24));
    if (found < 0)
      throw new Mp4AudioError('unsupported_audio', 'Fréquence AAC non prise en charge');
    return found;
  };
  let type = objectType();
  const frequencyIndex = frequency();
  const channels = bits.read(4);
  if (type === 5 || type === 29) {
    // HE-AAC: the core is described after the extension; ADTS carries the core.
    frequency();
    type = objectType();
  }
  if (type < 1 || type > 4) {
    throw new Mp4AudioError('unsupported_audio', `Profil AAC non pris en charge (${type})`);
  }
  if (channels < 1 || channels > 7 || frequencyIndex > 12) {
    throw new Mp4AudioError('unsupported_audio', 'AAC non pris en charge');
  }
  return { mimeType: 'audio/aac', adts: { profile: type - 1, frequencyIndex, channels } };
}

/** The length of an MPEG-4 descriptor, written over one to four bytes. */
function descriptor(data: Uint8Array, at: number): { tag: number; start: number; end: number } {
  const tag = u8(data, at);
  let size = 0;
  let next = at + 1;
  for (let i = 0; i < 4; i += 1) {
    const byte = u8(data, next);
    next += 1;
    size = (size << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) break;
  }
  return { tag, start: next, end: next + size };
}

/** esds: the decoder's description of the stream (ISO 14496-1). */
function esdsFormat(data: Uint8Array, esds: Box): AudioFormat {
  const es = descriptor(data, esds.start + 4);
  if (es.tag !== 0x03) throw new Mp4AudioError('unsupported_audio', 'Son illisible');
  let at = es.start + 2;
  const flags = u8(data, at);
  at += 1;
  if (flags & 0x80) at += 2;
  if (flags & 0x40) at += 1 + u8(data, at);
  if (flags & 0x20) at += 2;
  const config = descriptor(data, at);
  if (config.tag !== 0x04) throw new Mp4AudioError('unsupported_audio', 'Son illisible');
  const objectType = u8(data, config.start);
  if (objectType === 0x69 || objectType === 0x6b) return { mimeType: 'audio/mpeg', adts: null };
  if (objectType !== 0x40 && (objectType < 0x66 || objectType > 0x68)) {
    throw new Mp4AudioError('unsupported_audio', 'Format de son non pris en charge');
  }
  const specific = descriptor(data, config.start + 13);
  if (specific.tag !== 0x05) {
    if (objectType === 0x40) throw new Mp4AudioError('unsupported_audio', 'AAC illisible');
    throw new Mp4AudioError('unsupported_audio', 'AAC non pris en charge');
  }
  return aacFormat(data.subarray(specific.start, specific.end));
}

function findBox(data: Uint8Array, start: number, end: number, type: string): Box | undefined {
  for (const box of children(data, start, end)) {
    if (box.type === type) return box;
    if (box.type === 'wave') {
      const inner = findBox(data, box.start, box.end, type);
      if (inner) return inner;
    }
  }
  return undefined;
}

function sampleFormat(data: Uint8Array, stsd: Box): AudioFormat {
  const entry = children(data, stsd.start + 8, stsd.end)[0];
  if (!entry) throw new Mp4AudioError('no_audio', 'Pas de son');
  if (entry.type === '.mp3') return { mimeType: 'audio/mpeg', adts: null };
  if (entry.type !== 'mp4a') {
    throw new Mp4AudioError(
      'unsupported_audio',
      `Format de son non pris en charge (${entry.type})`,
    );
  }
  // A sound sample entry: 28 bytes, 16 more in version 1 (QuickTime), 36 more in version 2.
  const version = u16(data, entry.start + 8);
  const skip = version === 1 ? 44 : version === 2 ? 64 : 28;
  const esds = findBox(data, entry.start + skip, entry.end, 'esds');
  if (!esds) throw new Mp4AudioError('unsupported_audio', 'AAC illisible');
  return esdsFormat(data, esds);
}

interface Track {
  id: number;
  timescale: number;
  format: AudioFormat;
  stbl: Box | undefined;
}

function soundTrack(moov: Uint8Array): Track {
  const root: Box = { type: 'moov', start: 8, end: moov.length };
  for (const trak of children(moov, root.start, root.end).filter((box) => box.type === 'trak')) {
    const hdlr = path(moov, trak, ['mdia', 'hdlr']);
    if (!hdlr || fourcc(moov, hdlr.start + 8) !== 'soun') continue;
    const tkhd = child(moov, trak, 'tkhd');
    const mdhd = path(moov, trak, ['mdia', 'mdhd']);
    const stbl = path(moov, trak, ['mdia', 'minf', 'stbl']);
    const stsd = stbl && child(moov, stbl, 'stsd');
    if (!tkhd || !mdhd || !stsd) continue;
    const id = u32(moov, tkhd.start + (u8(moov, tkhd.start) === 1 ? 20 : 12));
    const timescale = u32(moov, mdhd.start + (u8(moov, mdhd.start) === 1 ? 20 : 12));
    if (timescale === 0) continue;
    return { id, timescale, format: sampleFormat(moov, stsd), stbl };
  }
  throw new Mp4AudioError('no_audio', 'Cette vidéo n’a pas de son');
}

/** The frames as they are found, in growing lists. */
class FrameList {
  readonly offsets: number[] = [];
  readonly sizes: number[] = [];
  readonly times: number[] = [];
  readonly durations: number[] = [];

  add(offset: number, size: number, time: number, duration: number): void {
    this.offsets.push(offset);
    this.sizes.push(size);
    this.times.push(time);
    this.durations.push(duration);
  }
}

/** A plain MP4: the sample tables of the track (stts, stsc, stsz, stco). */
function tableFrames(moov: Uint8Array, stbl: Box, frames: FrameList): number {
  const box = (type: string) => child(moov, stbl, type);
  const stts = box('stts');
  const stsc = box('stsc');
  const stsz = box('stsz') ?? box('stz2');
  const stco = box('stco') ?? box('co64');
  if (!stts || !stsc || !stsz || !stco) return 0;

  const sizes: number[] = [];
  if (stsz.type === 'stsz') {
    const constant = u32(moov, stsz.start + 4);
    const count = u32(moov, stsz.start + 8);
    for (let i = 0; i < count; i += 1) {
      sizes.push(constant !== 0 ? constant : u32(moov, stsz.start + 12 + i * 4));
    }
  } else {
    const field = u8(moov, stsz.start + 7);
    const count = u32(moov, stsz.start + 8);
    for (let i = 0; i < count; i += 1) {
      const at = stsz.start + 12;
      if (field === 16) sizes.push(u16(moov, at + i * 2));
      else if (field === 8) sizes.push(u8(moov, at + i));
      else sizes.push((u8(moov, at + (i >> 1)) >> (i % 2 === 0 ? 4 : 0)) & 0x0f);
    }
  }
  if (sizes.length === 0) return 0;

  const chunkOffsets: number[] = [];
  const chunkCount = u32(moov, stco.start + 4);
  for (let i = 0; i < chunkCount; i += 1) {
    chunkOffsets.push(
      stco.type === 'co64' ? u64(moov, stco.start + 8 + i * 8) : u32(moov, stco.start + 8 + i * 4),
    );
  }

  const deltas: number[] = [];
  const sttsCount = u32(moov, stts.start + 4);
  for (let i = 0; i < sttsCount && deltas.length < sizes.length; i += 1) {
    const count = u32(moov, stts.start + 8 + i * 8);
    const delta = u32(moov, stts.start + 12 + i * 8);
    for (let j = 0; j < count && deltas.length < sizes.length; j += 1) deltas.push(delta);
  }

  const stscCount = u32(moov, stsc.start + 4);
  const runs: { first: number; perChunk: number }[] = [];
  for (let i = 0; i < stscCount; i += 1) {
    runs.push({
      first: u32(moov, stsc.start + 8 + i * 12),
      perChunk: u32(moov, stsc.start + 12 + i * 12),
    });
  }

  let sample = 0;
  let time = 0;
  for (let chunk = 1; chunk <= chunkOffsets.length && sample < sizes.length; chunk += 1) {
    let perChunk = 0;
    for (const run of runs) if (run.first <= chunk) perChunk = run.perChunk;
    let offset = chunkOffsets[chunk - 1] ?? 0;
    for (let j = 0; j < perChunk && sample < sizes.length; j += 1) {
      const size = sizes[sample] ?? 0;
      const delta = deltas[sample] ?? deltas[deltas.length - 1] ?? 0;
      frames.add(offset, size, time, delta);
      offset += size;
      time += delta;
      sample += 1;
    }
  }
  return time;
}

interface TrackDefaults {
  duration: number;
  size: number;
}

function trackDefaults(moov: Uint8Array, trackId: number): TrackDefaults {
  const mvex = child(moov, { type: 'moov', start: 8, end: moov.length }, 'mvex');
  for (const trex of mvex ? children(moov, mvex.start, mvex.end) : []) {
    if (trex.type !== 'trex' || u32(moov, trex.start + 4) !== trackId) continue;
    return { duration: u32(moov, trex.start + 12), size: u32(moov, trex.start + 16) };
  }
  return { duration: 0, size: 0 };
}

/** A fragmented MP4: the frames of the track in one moof (tfhd, tfdt, trun). */
function fragmentFrames(
  moof: Uint8Array,
  moofOffset: number,
  trackId: number,
  defaults: TrackDefaults,
  startTime: number,
  frames: FrameList,
): number {
  let time = startTime;
  for (const traf of children(moof, 8, moof.length)) {
    if (traf.type !== 'traf') continue;
    const tfhd = child(moof, traf, 'tfhd');
    if (!tfhd || u32(moof, tfhd.start + 4) !== trackId) continue;
    const flags = u32(moof, tfhd.start) & 0xffffff;
    let at = tfhd.start + 8;
    let base = moofOffset;
    if (flags & 0x01) {
      base = u64(moof, at);
      at += 8;
    }
    if (flags & 0x02) at += 4;
    let duration = defaults.duration;
    let size = defaults.size;
    if (flags & 0x08) {
      duration = u32(moof, at);
      at += 4;
    }
    if (flags & 0x10) size = u32(moof, at);

    const tfdt = child(moof, traf, 'tfdt');
    if (tfdt)
      time = u8(moof, tfdt.start) === 1 ? u64(moof, tfdt.start + 4) : u32(moof, tfdt.start + 4);

    let dataOffset = base;
    for (const trun of children(moof, traf.start, traf.end)) {
      if (trun.type !== 'trun') continue;
      const runFlags = u32(moof, trun.start) & 0xffffff;
      const count = u32(moof, trun.start + 4);
      let field = trun.start + 8;
      if (runFlags & 0x01) {
        dataOffset = base + i32(moof, field);
        field += 4;
      }
      if (runFlags & 0x04) field += 4;
      for (let i = 0; i < count; i += 1) {
        let sampleDuration = duration;
        let sampleSize = size;
        if (runFlags & 0x100) {
          sampleDuration = u32(moof, field);
          field += 4;
        }
        if (runFlags & 0x200) {
          sampleSize = u32(moof, field);
          field += 4;
        }
        if (runFlags & 0x400) field += 4;
        if (runFlags & 0x800) field += 4;
        frames.add(dataOffset, sampleSize, time, sampleDuration);
        dataOffset += sampleSize;
        time += sampleDuration;
      }
    }
  }
  return time;
}

/** Finds the sound of an MP4 and lists its frames. Throws an Mp4AudioError when it cannot. */
export async function readMp4Audio(source: ByteSource): Promise<Mp4Audio> {
  const boxes = await topBoxes(source);
  const moovBox = boxes.find((box) => box.type === 'moov');
  if (!moovBox) throw new Mp4AudioError('not_mp4', 'Ce fichier n’est pas un MP4 lisible');
  const moov = await readBox(source, moovBox);
  const track = soundTrack(moov);

  const frames = new FrameList();
  let time = track.stbl ? tableFrames(moov, track.stbl, frames) : 0;
  const defaults = trackDefaults(moov, track.id);
  for (const box of boxes) {
    if (box.type !== 'moof') continue;
    const moof = await readBox(source, box);
    time = fragmentFrames(moof, box.offset, track.id, defaults, time, frames);
  }

  const kept = Array.from({ length: frames.offsets.length }, (_, i) => i).filter((i) => {
    const offset = frames.offsets[i] ?? 0;
    const size = frames.sizes[i] ?? 0;
    return size > 0 && offset + size <= source.size;
  });
  if (kept.length === 0) throw new Mp4AudioError('no_audio', 'Cette vidéo n’a pas de son');
  if (
    track.format.adts &&
    kept.some((i) => (frames.sizes[i] ?? 0) + ADTS_HEADER > ADTS_MAX_FRAME)
  ) {
    throw new Mp4AudioError('unsupported_audio', 'AAC non pris en charge');
  }

  const scale = track.timescale;
  const offsets = new Float64Array(kept.length);
  const sizes = new Uint32Array(kept.length);
  const times = new Float64Array(kept.length);
  const ends = new Float64Array(kept.length);
  kept.forEach((i, n) => {
    offsets[n] = frames.offsets[i] ?? 0;
    sizes[n] = frames.sizes[i] ?? 0;
    times[n] = (frames.times[i] ?? 0) / scale;
    ends[n] = ((frames.times[i] ?? 0) + (frames.durations[i] ?? 0)) / scale;
  });
  const first = times[0] ?? 0;
  const last = ends[kept.length - 1] ?? first;
  return {
    mimeType: track.format.mimeType,
    durationS: Math.max(0, last - first),
    adts: track.format.adts,
    frames: { offsets, sizes, times, ends },
  };
}

/** The 7 bytes that let an AAC frame be played alone (ISO 13818-7, no CRC). */
function writeAdtsHeader(
  out: Uint8Array,
  at: number,
  adts: NonNullable<Mp4Audio['adts']>,
  frameLength: number,
): void {
  out[at] = 0xff;
  out[at + 1] = 0xf1;
  out[at + 2] = (adts.profile << 6) | (adts.frequencyIndex << 2) | (adts.channels >> 2);
  out[at + 3] = ((adts.channels & 3) << 6) | (frameLength >> 11);
  out[at + 4] = (frameLength >> 3) & 0xff;
  out[at + 5] = ((frameLength & 7) << 5) | 0x1f;
  out[at + 6] = 0xfc;
}

/** Where each chunk starts: one every `maxSeconds` of the video, from its first frame. */
function chunkBounds(audio: Mp4Audio, maxSeconds: number): { first: number; end: number }[] {
  const { times } = audio.frames;
  const origin = times[0] ?? 0;
  const bounds: { first: number; end: number }[] = [];
  let first = 0;
  while (first < times.length) {
    const limit = origin + (bounds.length + 1) * maxSeconds;
    let end = first;
    while (end < times.length && (times[end] ?? 0) < limit) end += 1;
    if (end > first) bounds.push({ first, end });
    else bounds.push({ first, end: first });
    first = end;
  }
  return bounds.filter((bound) => bound.end > bound.first);
}

export function audioChunkCount(audio: Mp4Audio, maxSeconds: number): number {
  return chunkBounds(audio, maxSeconds).length;
}

/**
 * The sound, in chunks of at most `maxSeconds`, each a file that plays alone (AAC with ADTS, or
 * MP3). Times are counted from the start of the video's sound.
 */
export async function* audioChunks(
  source: ByteSource,
  audio: Mp4Audio,
  maxSeconds: number,
  fromIndex = 0,
): AsyncGenerator<AudioChunk> {
  const { offsets, sizes, times, ends } = audio.frames;
  const origin = times[0] ?? 0;
  const bounds = chunkBounds(audio, maxSeconds);
  const header = audio.adts ? ADTS_HEADER : 0;

  for (let index = fromIndex; index < bounds.length; index += 1) {
    const bound = bounds[index];
    if (!bound) break;
    let total = 0;
    for (let i = bound.first; i < bound.end; i += 1) total += header + (sizes[i] ?? 0);
    const bytes = new Uint8Array(total);
    let written = 0;

    let i = bound.first;
    while (i < bound.end) {
      // Frames that follow each other in the file are read at once.
      const start = offsets[i] ?? 0;
      let length = sizes[i] ?? 0;
      let next = i + 1;
      while (
        next < bound.end &&
        offsets[next] === start + length &&
        length + (sizes[next] ?? 0) <= MAX_RUN_READ
      ) {
        length += sizes[next] ?? 0;
        next += 1;
      }
      const data = await source.read(start, length);
      let at = 0;
      for (let j = i; j < next; j += 1) {
        const size = sizes[j] ?? 0;
        if (audio.adts) writeAdtsHeader(bytes, written, audio.adts, size + ADTS_HEADER);
        bytes.set(data.subarray(at, at + size), written + header);
        written += header + size;
        at += size;
      }
      i = next;
    }

    const startS = (times[bound.first] ?? origin) - origin;
    const endS = (ends[bound.end - 1] ?? 0) - origin;
    yield { index, startS, durationS: Math.max(0, endS - startS), bytes };
  }
}
