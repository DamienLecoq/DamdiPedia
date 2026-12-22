import {
  PLAYLIST_DESCRIPTION_CHARS,
  PLAYLIST_MAX_VIDEOS,
  type YoutubePlaylist,
} from '@damdipedia/shared';

/**
 * Reads a YouTube playlist with the YouTube Data API v3 (spec 8.8, step 4 lot 3): its title, then
 * its videos, 50 a call, in order. Private and deleted videos are left out. Each call costs 1 unit
 * of the free daily quota (10,000).
 */

export type YoutubeErrorCode = 'quota' | 'unavailable';

export class YoutubeError extends Error {
  readonly code: YoutubeErrorCode;

  constructor(code: YoutubeErrorCode, message: string = code) {
    super(message);
    this.name = 'YoutubeError';
    this.code = code;
  }
}

export type PlaylistReader = (id: string, apiKey: string) => Promise<YoutubePlaylist | null>;

const API = 'https://www.googleapis.com/youtube/v3';
const PAGE = 50;
const HIDDEN_TITLES = new Set(['Private video', 'Deleted video']);

interface Snippet {
  title?: unknown;
  description?: unknown;
  channelTitle?: unknown;
  videoOwnerChannelTitle?: unknown;
  resourceId?: { videoId?: unknown };
}

export async function youtubeGet(
  fetcher: typeof fetch,
  path: string,
  params: Record<string, string>,
): Promise<Record<string, unknown>> {
  const url = `${API}/${path}?${new URLSearchParams(params).toString()}`;
  let response: Response;
  try {
    response = await fetcher(url);
  } catch (error) {
    throw new YoutubeError('unavailable', error instanceof Error ? error.message : String(error));
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return body;
  const reasons = JSON.stringify(body);
  if (
    response.status === 403 &&
    /quotaExceeded|dailyLimitExceeded|rateLimitExceeded/.test(reasons)
  ) {
    throw new YoutubeError('quota');
  }
  if (response.status === 404) return { items: [] };
  throw new YoutubeError('unavailable', `YouTube ${response.status}`);
}

export function youtubeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function createPlaylistReader(fetcher: typeof fetch = fetch): PlaylistReader {
  return async (id, apiKey) => {
    const found = await youtubeGet(fetcher, 'playlists', { part: 'snippet', id, key: apiKey });
    const playlist = Array.isArray(found.items) ? (found.items[0] as { snippet?: Snippet }) : null;
    if (!playlist?.snippet) return null;

    const videos: YoutubePlaylist['videos'] = [];
    let pageToken = '';
    let truncated = false;
    let position = 0;
    for (;;) {
      const page = await youtubeGet(fetcher, 'playlistItems', {
        part: 'snippet',
        playlistId: id,
        maxResults: String(PAGE),
        key: apiKey,
        ...(pageToken ? { pageToken } : {}),
      });
      const items = Array.isArray(page.items) ? (page.items as Array<{ snippet?: Snippet }>) : [];
      for (const item of items) {
        position += 1;
        const videoId = item.snippet?.resourceId?.videoId;
        const title = youtubeText(item.snippet?.title);
        if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) continue;
        if (HIDDEN_TITLES.has(title) || !item.snippet?.videoOwnerChannelTitle) continue;
        if (videos.some((video) => video.video_id === videoId)) continue;
        if (videos.length === PLAYLIST_MAX_VIDEOS) {
          truncated = true;
          break;
        }
        const description = youtubeText(item.snippet?.description).slice(
          0,
          PLAYLIST_DESCRIPTION_CHARS,
        );
        videos.push({ video_id: videoId, title: title || videoId, position, description });
      }
      pageToken = typeof page.nextPageToken === 'string' ? page.nextPageToken : '';
      if (!pageToken || truncated) break;
    }
    return {
      id,
      title: youtubeText(playlist.snippet.title) || id,
      channel: youtubeText(playlist.snippet.channelTitle) || null,
      videos,
      truncated,
    };
  };
}
