/**
 * The pages of the links a capture holds (plan, line 54): their title and their summary, as the page
 * gives them to link previews (`og:title`, `og:description`, `description`). A text shared by an app
 * often ends with the link of the session, whose page gives what the text does not: Hevy's gives the
 * volume and the records. Only the head of a public page is read, quickly; a page that does not
 * answer is left out.
 */

export interface PageSummary {
  url: string;
  title: string;
  description: string;
}

/** Fetches a page: `fetch` in the Worker, a fake in the tests. */
export type FetchPage = (url: string, init: RequestInit) => Promise<Response>;

/** At most this many links read for one capture. */
export const MAX_PAGES = 2;
const TIMEOUT_MS = 4000;
/** The head of a page is at its start: what comes after is not read. */
const MAX_BYTES = 300_000;
const MAX_TITLE = 200;
const MAX_DESCRIPTION = 400;

const LINK = /https?:\/\/[^\s<>"'«»()[\]{}]+/gi;

/** The http(s) links of a text, each once, in order, without the punctuation that ends a sentence. */
export function linksIn(text: string, limit = MAX_PAGES): string[] {
  const links: string[] = [];
  for (const match of text.matchAll(LINK)) {
    const link = match[0].replace(/[.,;:!?]+$/, '');
    if (!links.includes(link) && isPublicUrl(link)) links.push(link);
    if (links.length >= limit) break;
  }
  return links;
}

/** A public address: not this machine, not an address of a private network, not an IP. */
export function isPublicUrl(link: string): boolean {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || !host.includes('.')) return false;
  if (/^[\d.]+$/.test(host) || host.startsWith('[')) return false;
  return !/\.(local|localhost|internal|home|lan|test|example|invalid)$/.test(host);
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** The text of an attribute or of the title, its entities decoded and its spaces folded. */
function decoded(text: string, length: number): string {
  const plain = text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => safeChar(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => safeChar(Number.parseInt(decimal, 10)))
    .replace(/&([a-z]+);/gi, (entity, name: string) => ENTITIES[name.toLowerCase()] ?? entity)
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > length ? `${plain.slice(0, length - 1)}…` : plain;
}

function safeChar(code: number): string {
  return Number.isFinite(code) && code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
}

const ATTRIBUTE = /([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

function attributes(tag: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of tag.matchAll(ATTRIBUTE)) {
    const name = match[1]?.toLowerCase();
    if (name && !found.has(name)) found.set(name, match[2] ?? match[3] ?? match[4] ?? '');
  }
  return found;
}

/** The title and the summary a page gives for its previews: its Open Graph ones first. */
export function readPageSummary(html: string): { title: string; description: string } {
  const meta = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    const name = (attrs.get('property') ?? attrs.get('name'))?.toLowerCase();
    const content = attrs.get('content');
    if (name && content !== undefined && !meta.has(name)) meta.set(name, content);
  }
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  return {
    title: decoded(meta.get('og:title') ?? meta.get('twitter:title') ?? title, MAX_TITLE),
    description: decoded(
      meta.get('og:description') ??
        meta.get('description') ??
        meta.get('twitter:description') ??
        '',
      MAX_DESCRIPTION,
    ),
  };
}

/** The start of a page, up to its head's end or MAX_BYTES. */
async function pageHead(response: Response): Promise<string> {
  if (!response.body) return '';
  // The bytes of the page: the stream of a response is typed loosely in the Workers.
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let html = '';
  let bytes = 0;
  try {
    while (bytes < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      html += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return html;
}

async function summarize(url: string, fetchPage: FetchPage): Promise<PageSummary | null> {
  try {
    const response = await fetchPage(url, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'Mozilla/5.0 (compatible; DamdiPedia/1.0)',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !/html/i.test(type)) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const { title, description } = readPageSummary(await pageHead(response));
    return title || description ? { url, title, description } : null;
  } catch {
    // Slow, refused or not a page: the Librarian does without it.
    return null;
  }
}

/** The pages of the first links of a text, read at the same time; those that fail are left out. */
export async function summarizePages(text: string, fetchPage: FetchPage): Promise<PageSummary[]> {
  const pages = await Promise.all(linksIn(text).map((url) => summarize(url, fetchPage)));
  return pages.filter((page): page is PageSummary => page !== null);
}
