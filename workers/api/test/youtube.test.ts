import { describe, expect, it, vi } from 'vitest';
import { createPlaylistReader, YoutubeError } from '../src/youtube/playlist';
import { createVideoReader, isoDurationSeconds } from '../src/youtube/videos';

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

describe('reading YouTube videos', () => {
  function videos(items: unknown[]) {
    return vi.fn((_url: string) => Promise.resolve(Response.json({ items })));
  }

  it('gives their title, length, and whether the AI can watch them, in the order asked', async () => {
    const fetcher = videos([
      {
        id: 'bbbbbbbbbbb',
        snippet: { title: 'En direct', liveBroadcastContent: 'live' },
        contentDetails: { duration: 'P0D' },
        status: { privacyStatus: 'public' },
      },
      {
        id: 'aaaaaaaaaaa',
        snippet: {
          title: ' Leçon 1 ',
          description: ' Les particules は et が. ',
          liveBroadcastContent: 'none',
        },
        contentDetails: { duration: 'PT1H2M3S' },
        status: { privacyStatus: 'public' },
      },
      {
        id: 'ccccccccccc',
        snippet: { title: 'Non répertoriée', liveBroadcastContent: 'none' },
        contentDetails: { duration: 'PT10M' },
        status: { privacyStatus: 'unlisted' },
      },
    ]);
    const read = createVideoReader(fetcher as unknown as typeof fetch);
    expect(await read(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd'], 'key')).toEqual(
      [
        {
          video_id: 'aaaaaaaaaaa',
          title: 'Leçon 1',
          duration_s: 3723,
          description: 'Les particules は et が.',
          blocker: null,
        },
        { video_id: 'bbbbbbbbbbb', title: 'En direct', duration_s: 0, blocker: 'live' },
        { video_id: 'ccccccccccc', title: 'Non répertoriée', duration_s: 600, blocker: 'private' },
      ],
    );
    const url = String(fetcher.mock.calls[0]?.[0]);
    expect(url).toContain('/videos?');
    expect(url).toContain('id=aaaaaaaaaaa%2Cbbbbbbbbbbb%2Cccccccccccc%2Cddddddddddd');
  });

  it('reads ISO 8601 lengths', () => {
    expect(isoDurationSeconds('PT45S')).toBe(45);
    expect(isoDurationSeconds('P1DT2S')).toBe(86_402);
    expect(isoDurationSeconds('PT')).toBe(0);
    expect(isoDurationSeconds(3)).toBe(0);
  });
});
