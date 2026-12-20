import { describe, expect, it, vi } from 'vitest';
import { createPlaylistReader, YoutubeError } from '../src/youtube/playlist';

function item(
  videoId: string,
  title: string,
  owner: string | null = 'Cours de japonais !',
  description = '',
) {
  return {
    snippet: {
      title,
      description,
      resourceId: { videoId },
      ...(owner ? { videoOwnerChannelTitle: owner } : {}),
    },
  };
}

function youtube(pages: Record<string, unknown>[], playlist: unknown[] = [PLAYLIST]) {
  let page = 0;
  return vi.fn((url: string) => {
    const body = url.includes('/playlists?') ? { items: playlist } : pages[page++];
    return Promise.resolve(Response.json(body));
  });
}

const PLAYLIST = { snippet: { title: 'Cours de japonais !', channelTitle: 'Julien' } };

describe('reading a YouTube playlist', () => {
  it('gives its videos in order, page after page, without the private ones', async () => {
    const fetcher = youtube([
      {
        items: [item('aaaaaaaaaaa', 'Leçon 1'), item('bbbbbbbbbbb', 'Private video', null)],
        nextPageToken: 'next',
      },
      {
        items: [
          item('ccccccccccc', 'Leçon 2', undefined, '  Les katakana.\n' + 'x'.repeat(3000)),
          item('aaaaaaaaaaa', 'Leçon 1 encore'),
        ],
      },
    ]);
    const read = createPlaylistReader(fetcher as unknown as typeof fetch);
    expect(await read('PLabcdefghijkl', 'key-1')).toEqual({
      id: 'PLabcdefghijkl',
      title: 'Cours de japonais !',
      channel: 'Julien',
      videos: [
        { video_id: 'aaaaaaaaaaa', title: 'Leçon 1', position: 1, description: '' },
        {
          video_id: 'ccccccccccc',
          title: 'Leçon 2',
          position: 3,
          // Its description, shortened.
          description: ('Les katakana.\n' + 'x'.repeat(3000)).slice(0, 2000),
        },
      ],
      truncated: false,
    });
    const urls = fetcher.mock.calls.map(([url]) => url);
    expect(urls[1]).toContain('playlistId=PLabcdefghijkl');
    expect(urls[2]).toContain('pageToken=next');
    expect(urls.every((url) => url.includes('key=key-1'))).toBe(true);
  });

  it('says when the playlist is missing or the quota is spent', async () => {
    const missing = createPlaylistReader(youtube([], []) as unknown as typeof fetch);
    expect(await missing('PLabcdefghijkl', 'key')).toBeNull();
    const spent = createPlaylistReader(() =>
      Promise.resolve(
        Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 }),
      ),
    );
    await expect(spent('PLabcdefghijkl', 'key')).rejects.toEqual(new YoutubeError('quota'));
  });
});
