import { HEIC_EXTENSIONS, heicToJpeg, isHeic } from './heic';

/** The longest side of a photo sent to the AI: its writing stays readable, the file small. */
const LONGEST_SIDE = 2000;
/** The same for a HEIC photo kept as a file of an entry: a phone's 12 million pixels stay whole. */
const KEPT_LONGEST_SIDE = 4096;
/** A JPEG already small enough is sent as it is. */
const SMALL_ENOUGH = 1.5 * 1024 * 1024;

/** What a picker of photos offers: every picture, HEIC ones named for the browsers that hide them. */
export const PHOTO_ACCEPT = ['image/*', ...HEIC_EXTENSIONS].join(',');

/**
 * A photo made lighter before it is sent (spec 8.10, answers written on paper): at most 2000 px on
 * its longest side, in JPEG, turned the right way. Kept as it is when it cannot be read.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  return (await drawSmaller(file)) ?? (await fromHeic(file, LONGEST_SIDE)) ?? file;
}

/**
 * A file as the app keeps it: a HEIC photo in JPEG, that every browser shows; any other as it is.
 * So is a HEIC photo that cannot be read: it is then refused for its kind.
 */
export async function keepablePhoto(file: File): Promise<File> {
  return (await fromHeic(file, KEPT_LONGEST_SIDE)) ?? file;
}

function jpegFile(content: Blob, name: string): File {
  return new File([content], `${name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`, {
    type: 'image/jpeg',
  });
}

/** A photo in HEIC turned into JPEG; null for another file, or one that cannot be read. */
async function fromHeic(file: File, longestSide: number): Promise<File | null> {
  if (!(await isHeic(file))) return null;
  try {
    return jpegFile(await heicToJpeg(file, longestSide), file.name);
  } catch {
    return null;
  }
}

/** A photo the browser reads by itself, made lighter; null when it does not. */
async function drawSmaller(file: File): Promise<File | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.type === 'image/jpeg' && file.size <= SMALL_ENOUGH) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return null;
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    return blob && jpegFile(blob, file.name);
  } catch {
    return null;
  }
}
