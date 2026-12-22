import { PLAYLIST_DESCRIPTION_CHARS, type YoutubeVideo } from '@damdipedia/shared';
import { youtubeGet, youtubeText } from './playlist';

/**
 * Reads videos with the YouTube Data API v3 (lot added to step 4), before their transcript: their
 * title, their length, and whether the AI can watch them (public, not a live in progress). Up to 50
 * videos for 1 unit of the free daily quota.
 */

export type VideoReader = (ids: string[], apiKey: string) => Promise<YoutubeVideo[]>;

interface VideoItem {
  id?: unknown;
  snippet?: { title?: unknown; description?: unknown; liveBroadcastContent?: unknown };
  contentDetails?: { duration?: unknown };
  status?: { privacyStatus?: unknown };
}

const DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;

/** "PT1H2M3S" in seconds; 0 when it cannot be read (a live gives "P0D"). */
export function isoDurationSeconds(value: unknown): number {
  const match = typeof value === 'string' ? DURATION.exec(value) : null;
  if (!match) return 0;
  const [, days, hours, minutes, seconds] = match;
  return (
    Number(days ?? 0) * 86_400 +
    Number(hours ?? 0) * 3_600 +
    Number(minutes ?? 0) * 60 +
    Number(seconds ?? 0)
  );
}

export function createVideoReader(fetcher: typeof fetch = fetch): VideoReader {
  return async (ids, apiKey) => {
    const page = await youtubeGet(fetcher, 'videos', {
      part: 'snippet,contentDetails,status',
      id: ids.join(','),
      maxResults: String(ids.length),
      key: apiKey,
    });
    const items = Array.isArray(page.items) ? (page.items as VideoItem[]) : [];
    const found = new Map<string, YoutubeVideo>();
    for (const item of items) {
      if (typeof item.id !== 'string' || !ids.includes(item.id)) continue;
      const durationS = isoDurationSeconds(item.contentDetails?.duration);
      const live = item.snippet?.liveBroadcastContent;
      const description = youtubeText(item.snippet?.description).slice(
        0,
        PLAYLIST_DESCRIPTION_CHARS,
      );
      found.set(item.id, {
        video_id: item.id,
        title: youtubeText(item.snippet?.title) || item.id,
        duration_s: durationS,
        ...(description && { description }),
        blocker:
          item.status?.privacyStatus !== 'public'
            ? 'private'
            : live === 'live' || live === 'upcoming' || durationS <= 0
              ? 'live'
              : null,
      });
    }
    return ids.flatMap((id) => {
      const video = found.get(id);
      return video ? [video] : [];
    });
  };
}
