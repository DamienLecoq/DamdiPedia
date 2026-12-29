import { describe, expect, it, vi } from 'vitest';
import {
  isPublicUrl,
  linksIn,
  readPageSummary,
  summarizePages,
  type FetchPage,
} from '../src/librarian/pages';

// The pages of the links of a capture (plan, line 54): their title and summary, read quickly.

describe('linksIn', () => {
  it('finds the links of a text, each once, without the end of the sentence', () => {
    expect(
      linksIn(
        'Vu https://hevy.com/workout/Ab12. Et (https://example.org/a?b=1), puis https://hevy.com/workout/Ab12 !',
        5,
      ),
    ).toEqual(['https://hevy.com/workout/Ab12', 'https://example.org/a?b=1']);
  });

  it('keeps the first two, and public addresses only', () => {
    expect(
      linksIn(
        'http://localhost:8787/x http://192.168.1.2/y https://box.local/z https://a.com https://b.com https://c.com',
      ),
    ).toEqual(['https://a.com', 'https://b.com']);
    expect(isPublicUrl('https://user:secret@a.com/')).toBe(false);
    expect(isPublicUrl('ftp://a.com/')).toBe(false);
    expect(isPublicUrl('https://[::1]/')).toBe(false);
  });
});

describe('readPageSummary', () => {
  it('prefers the Open Graph title and summary, entities decoded', () => {
    expect(
      readPageSummary(`<head><title>Site &amp; co</title>
        <meta content="Séance &quot;du soir&quot;" property="og:title">
        <meta name='description' content='1 record &#8226; 1&nbsp;160 kg &#x2022; 3 séries'>
        </head>`),
    ).toEqual({
      title: 'Séance "du soir"',
      description: '1 record • 1 160 kg • 3 séries',
    });
  });

  it('falls back on the title, and gives nothing for a page without them', () => {
    expect(readPageSummary('<title>  Un   titre </title>')).toEqual({
      title: 'Un titre',
      description: '',
    });
    expect(readPageSummary('<p>rien</p>')).toEqual({ title: '', description: '' });
  });
});

describe('summarizePages', () => {
  const html = (body: string, type = 'text/html; charset=utf-8') =>
    new Response(body, { headers: { 'content-type': type } });

  it('reads the pages that answer, and leaves out the others', async () => {
    const fetchPage = vi.fn<FetchPage>((url) => {
      if (url === 'https://a.com/1') {
        return Promise.resolve(html('<head><meta name="description" content="Un résumé"></head>'));
      }
      if (url === 'https://b.com/2') return Promise.resolve(html('{}', 'application/json'));
      return Promise.reject(new Error('timeout'));
    });
    expect(await summarizePages('https://a.com/1 https://b.com/2', fetchPage)).toEqual([
      { url: 'https://a.com/1', title: '', description: 'Un résumé' },
    ]);
    expect(await summarizePages('https://c.com/3', fetchPage)).toEqual([]);
    expect(await summarizePages('pas de lien', fetchPage)).toEqual([]);
  });

  it('stops reading at the end of the head', async () => {
    const encoder = new TextEncoder();
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(
          encoder.encode(pulled === 1 ? '<head><title>Titre</title></head>' : 'x'.repeat(1000)),
        );
      },
    });
    const fetchPage: FetchPage = () =>
      Promise.resolve(new Response(body, { headers: { 'content-type': 'text/html' } }));
    expect(await summarizePages('https://a.com/', fetchPage)).toEqual([
      { url: 'https://a.com/', title: 'Titre', description: '' },
    ]);
    expect(pulled).toBeLessThan(5);
  });
});
