/** What another app shared (manifest share_target): a text to tell, and the link in it, if any. */
export interface Shared {
  /** The title, text and address shared, each once, one per line. */
  text: string;
  /** The address shared, or the first one in the text. */
  link: string | null;
}

const LINK = /https?:\/\/[^\s<>"]+/i;

/**
 * Reads a share. Apps fill its fields as they please: YouTube sends the address in `text`,
 * Chrome the page's title in `title` and its address in `url` or `text`.
 */
export function readShare(params: URLSearchParams): Shared {
  const parts = ['title', 'text', 'url']
    .map((name) => (params.get(name) ?? '').trim())
    .filter((part) => part !== '');
  // A part another one already holds (the address repeated in the text) is told once.
  const kept = parts.filter(
    (part, index) =>
      parts.indexOf(part) === index &&
      !parts.some((other, at) => at !== index && other !== part && other.includes(part)),
  );
  const url = (params.get('url') ?? '').trim();
  const link = LINK.test(url) ? url : (LINK.exec(parts.join('\n'))?.[0] ?? null);
  return { text: kept.join('\n'), link };
}
