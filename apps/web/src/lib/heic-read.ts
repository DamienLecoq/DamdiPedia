import createLibheif from 'libheif-js/libheif-wasm/libheif.js';

/** The pixels of a picture, four bytes each: red, green, blue and opacity. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** What libheif-js adds in JavaScript over libheif, absent from its types. */
interface HeifImage {
  get_width(): number;
  get_height(): number;
  is_primary(): boolean;
  display(target: Pixels, done: (shown: Pixels | null) => void): void;
}
interface Libheif {
  HeifDecoder: new () => { decode(file: Uint8Array): HeifImage[] };
}

/**
 * The main picture of a HEIC file, turned the right way (libheif follows the turn the phone wrote
 * in the file). `wasm` is libheif itself, compiled to WebAssembly. Throws when the file is not one,
 * or is damaged.
 */
export async function readHeic(file: Uint8Array, wasm: ArrayBuffer): Promise<Pixels> {
  const { HeifDecoder } = createLibheif({ wasmBinary: wasm }) as unknown as Libheif;
  const images = new HeifDecoder().decode(file);
  // A phone may keep several in one file: a burst, a depth map.
  const image = images.find((one) => one.is_primary()) ?? images[0];
  if (!image) throw new Error('No picture in this HEIC file');
  const width = image.get_width();
  const height = image.get_height();
  const pixels: Pixels = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  const shown = await new Promise<Pixels | null>((resolve) => image.display(pixels, resolve));
  if (!shown) throw new Error('Unreadable HEIC picture');
  return shown;
}
