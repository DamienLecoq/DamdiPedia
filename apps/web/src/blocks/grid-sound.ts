import { gridCellOn, type Block, type GridSound } from '@damdipedia/shared';

type GridBlock = Extract<Block, { kind: 'grid' }>;

/**
 * Listening to a grid (spec 10.4): its checked cells played in a loop, at its tempo, a sound by
 * line, synthesized in the browser (Web Audio, no sample to load). Nothing plays by itself: only
 * "Écouter" starts it.
 */

/** The seconds of a cell: a beat is a group of cells. */
export function cellSeconds(tempo: number, group: number): number {
  return 60 / tempo / Math.max(1, group);
}

/** The sounds of each cell of a grid, in order: what the loop plays. */
export function gridSchedule(block: GridBlock): GridSound[][] {
  return Array.from({ length: block.config.cells }, (_, index) =>
    block.config.rows.flatMap((row) =>
      row.sound !== null && gridCellOn(block, row.id, index) ? [row.sound] : [],
    ),
  );
}

let shared: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/** The audio context of the page, made on the first click (browsers wait for one). */
function audio(): AudioContext | null {
  if (shared) return shared;
  const Context =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  shared = new Context();
  return shared;
}

export function canListen(): boolean {
  return (
    typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window)
  );
}

function noiseBuffer(context: AudioContext): AudioBuffer {
  if (noise) return noise;
  const length = Math.floor(context.sampleRate * 0.5);
  noise = context.createBuffer(1, length, context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let index = 0; index < length; index += 1) samples[index] = Math.random() * 2 - 1;
  return noise;
}

/** A gain that falls from `peak` to silence in `seconds`, from `time`. */
function envelope(context: AudioContext, time: number, peak: number, seconds: number): GainNode {
  const gain = context.createGain();
  gain.gain.setValueAtTime(peak, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + seconds);
  gain.connect(context.destination);
  return gain;
}

function playNoise(
  context: AudioContext,
  time: number,
  filter: BiquadFilterType,
  hz: number,
  peak: number,
  seconds: number,
) {
  const source = context.createBufferSource();
  source.buffer = noiseBuffer(context);
  const band = context.createBiquadFilter();
  band.type = filter;
  band.frequency.value = hz;
  source.connect(band);
  band.connect(envelope(context, time, peak, seconds));
  source.start(time);
  source.stop(time + seconds);
}

function playTone(
  context: AudioContext,
  time: number,
  from: number,
  to: number,
  peak: number,
  seconds: number,
  wave: OscillatorType,
) {
  const oscillator = context.createOscillator();
  oscillator.type = wave;
  oscillator.frequency.setValueAtTime(from, time);
  if (to !== from) oscillator.frequency.exponentialRampToValueAtTime(to, time + seconds);
  oscillator.connect(envelope(context, time, peak, seconds));
  oscillator.start(time);
  oscillator.stop(time + seconds);
}

function play(context: AudioContext, sound: GridSound, time: number) {
  switch (sound) {
    case 'low':
      playTone(context, time, 150, 45, 0.9, 0.35, 'sine');
      break;
    case 'snap':
      playNoise(context, time, 'highpass', 1200, 0.5, 0.18);
      playTone(context, time, 200, 160, 0.25, 0.1, 'triangle');
      break;
    case 'high':
      playNoise(context, time, 'highpass', 7000, 0.3, 0.05);
      break;
    case 'tone':
      playTone(context, time, 660, 660, 0.25, 0.12, 'triangle');
      break;
  }
}

/**
 * Plays a grid in a loop until stopped, calling `onCell` as each cell sounds (to show where the
 * loop is). Returns the function that stops it; null when the browser has no sound.
 */
export function listen(block: GridBlock, onCell: (index: number) => void): (() => void) | null {
  const context = audio();
  if (!context) return null;
  void context.resume();
  const cells = gridSchedule(block);
  const step = cellSeconds(block.data.tempo, block.config.group);
  let next = context.currentTime + 0.05;
  let index = 0;
  const timers = new Set<number>();

  // A short look ahead, so that timers late by a few milliseconds do not shift the beat.
  const tick = () => {
    while (next < context.currentTime + 0.12) {
      const cell = index;
      for (const sound of cells[cell] ?? []) play(context, sound, next);
      const timer = window.setTimeout(
        () => {
          timers.delete(timer);
          onCell(cell);
        },
        Math.max(0, (next - context.currentTime) * 1000),
      );
      timers.add(timer);
      next += step;
      index = (index + 1) % cells.length;
    }
  };
  tick();
  const interval = window.setInterval(tick, 25);
  return () => {
    window.clearInterval(interval);
    for (const timer of timers) window.clearTimeout(timer);
    timers.clear();
  };
}
