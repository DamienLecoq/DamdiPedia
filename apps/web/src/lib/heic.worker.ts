import wasmUrl from 'libheif-js/libheif-wasm/libheif.wasm?url';
import { readHeic } from './heic-read';
import type { HeicAnswer, HeicRequest } from './heic';

/**
 * Reads one HEIC photo and writes it in JPEG, away from the page: a photo of 12 million pixels
 * takes a second or more, and the screen must not freeze (lib/heic.ts).
 */
const page = self as unknown as {
  onmessage: ((event: MessageEvent<HeicRequest>) => void) | null;
  postMessage: (answer: HeicAnswer) => void;
};

page.onmessage = ({ data }) => {
  toJpeg(data).then(
    (jpeg) => page.postMessage({ jpeg }),
    (error: unknown) => page.postMessage({ problem: String(error) }),
  );
};

async function toJpeg({ file, longestSide }: HeicRequest): Promise<Blob> {
  const [bytes, wasm] = await Promise.all([file.arrayBuffer(), readWasm()]);
  const { width, height, data } = await readHeic(new Uint8Array(bytes), wasm);
  const scale = Math.min(1, longestSide / Math.max(width, height));
  const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  const picture = await createImageBitmap(new ImageData(data, width, height));
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

async function readWasm(): Promise<ArrayBuffer> {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error(`libheif: ${response.status}`);
  return response.arrayBuffer();
}
