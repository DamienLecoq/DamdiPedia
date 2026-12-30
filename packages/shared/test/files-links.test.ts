import { describe, expect, it } from 'vitest';
import { addedFileType, extensionOfType, splitTextPages } from '../src/files';
import { githubRepoRef, readLinkPreview, youtubeVideoId } from '../src/links';

describe('files', () => {
  it('knows a file by its extension, whatever its case', () => {
    expect(addedFileType('Cours 3.PDF')).toEqual({ kind: 'pdf', contentType: 'application/pdf' });
    expect(addedFileType('notes.md')).toEqual({ kind: 'txt', contentType: 'text/markdown' });
    expect(addedFileType('jaquette.jpeg')).toEqual({ kind: 'image', contentType: 'image/jpeg' });
    expect(addedFileType('archive.zip')).toBeNull();
    expect(addedFileType('README')).toBeNull();
  });

  it('knows which extension a file of a type takes, for a name that has none', () => {
    expect(extensionOfType('application/pdf')).toBe('pdf');
    expect(extensionOfType('image/JPEG')).toBe('jpg');
    expect(extensionOfType('text/plain; charset=UTF-8')).toBe('txt');
    expect(extensionOfType('application/zip')).toBeNull();
    expect(extensionOfType('')).toBeNull();
  });

  it('cuts a long text into pages at line breaks', () => {
    const line = 'x'.repeat(30) + '\n';
    const pages = splitTextPages(line.repeat(10), 100);
    expect(pages.every((page) => page.length <= 100)).toBe(true);
    expect(pages.every((page) => page.endsWith('\n'))).toBe(true);
    expect(pages.join('')).toBe(line.repeat(10));
  });

  it('cuts a text without line breaks at the size, and drops what the base refuses', () => {
    expect(splitTextPages('a'.repeat(250), 100).map((page) => page.length)).toEqual([100, 100, 50]);
    expect(splitTextPages('a\0b\r\nc')).toEqual(['ab\nc']);
    expect(splitTextPages('  \n ')).toEqual([]);
  });
});

describe('links', () => {
  it('finds the video of any YouTube link', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=uHGShqcAHlQ',
      'https://youtube.com/watch?feature=share&v=uHGShqcAHlQ&t=42s',
      'https://youtu.be/uHGShqcAHlQ?si=abc',
      'https://www.youtube.com/shorts/uHGShqcAHlQ',
      'https://m.youtube.com/embed/uHGShqcAHlQ',
    ]) {
      expect(youtubeVideoId(url)).toBe('uHGShqcAHlQ');
    }
    expect(youtubeVideoId('https://www.youtube.com/@nintendo')).toBeNull();
    expect(youtubeVideoId('https://vimeo.com/123456789')).toBeNull();
  });

  it('finds the repo of a GitHub link, a page in it included', () => {
    expect(githubRepoRef('https://github.com/DamienLecoq/DamdiPedia')).toBe(
      'damienlecoq/damdipedia',
    );
    expect(githubRepoRef('https://github.com/microsoft/TypeScript/tree/main/src')).toBe(
      'microsoft/typescript',
    );
    expect(githubRepoRef('github.com/vitejs/vite.git')).toBe('vitejs/vite');
    expect(githubRepoRef('https://github.com/DamienLecoq')).toBeNull();
    expect(githubRepoRef('https://github.com/topics/game-engine')).toBeNull();
    expect(githubRepoRef('https://gitlab.com/a/b')).toBeNull();
  });

  it('reads a stored preview, and leaves out one that no longer fits', () => {
    const fetched_at = '2026-12-14T10:00:00Z';
    expect(
      readLinkPreview({
        kind: 'youtube',
        ref: 'uHGShqcAHlQ',
        data: { status: 'ok', title: 'Trailer', channel: 'Nintendo' },
        fetched_at,
      }),
    ).toEqual({
      kind: 'youtube',
      ref: 'uHGShqcAHlQ',
      data: { status: 'ok', title: 'Trailer', channel: 'Nintendo' },
      fetched_at,
    });
    expect(
      readLinkPreview({ kind: 'github_repo', ref: 'a/b', data: { status: 'ok' }, fetched_at }),
    ).toBeNull();
  });
});
