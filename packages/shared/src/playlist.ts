import { z } from 'zod';

/**
 * Import of a YouTube playlist (spec 8.8, step 4 lot 3): the `api` Worker reads it with the YouTube
 * Data API, the app makes a « Leçon vidéo » entry per video, in order, seen or not.
 */

/** A playlist's id from its address (`list=`), or the id itself. */
export function youtubePlaylistId(value: string): string | null {
  const text = value.trim();
  const fromUrl = /[?&]list=([\w-]{10,64})(?:[&#]|$)/.exec(text)?.[1];
  if (fromUrl) return fromUrl;
  return /^(?:PL|UU|OL|FL|LL|RD)[\w-]{10,62}$/.test(text) ? text : null;
}

export function youtubePlaylistUrl(id: string): string {
  return `https://www.youtube.com/playlist?list=${id}`;
}

export function youtubeVideoUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

/** The characters of a video's description kept. */
export const PLAYLIST_DESCRIPTION_CHARS = 2_000;

/** The most videos read from one playlist. */
export const PLAYLIST_MAX_VIDEOS = 500;

export const youtubePlaylistRequestSchema = z.object({ url: z.string().trim().min(1).max(500) });
export type YoutubePlaylistRequest = z.infer<typeof youtubePlaylistRequestSchema>;

export const youtubePlaylistSchema = z.object({
  id: z.string(),
  title: z.string(),
  channel: z.string().nullable(),
  /** In the playlist's order; private and deleted videos are left out. */
  videos: z
    .array(
      z.object({
        video_id: z.string().regex(/^[\w-]{11}$/),
        title: z.string(),
        /** 1 for the first video. */
        position: z.number().int().positive(),
        /** Its description on YouTube, shortened: the AI reads it to build a path. */
        description: z.string().max(PLAYLIST_DESCRIPTION_CHARS).optional(),
      }),
    )
    .max(PLAYLIST_MAX_VIDEOS),
  /** The playlist has more videos than read. */
  truncated: z.boolean(),
});
export type YoutubePlaylist = z.infer<typeof youtubePlaylistSchema>;

/** What the import made: the playlist's entry (a Source) and the lessons added. */
export const playlistImportSchema = z.object({
  source_id: z.uuid(),
  type_id: z.uuid(),
  added: z.number().int().min(0),
  kept: z.number().int().min(0),
  /** Each video with its lesson, in the playlist's order: to transcribe those chosen. */
  lessons: z.array(z.object({ video_id: z.string(), entry_id: z.uuid() })),
});
export type PlaylistImport = z.infer<typeof playlistImportSchema>;

/** The type the lessons get, and its fields. */
export const LESSON_TYPE_NAME = 'Leçon vidéo';
export const LESSON_FIELDS = {
  video: 'video',
  order: 'ordre',
  seen: 'vue',
} as const;

/** A transcript is at times a second or two late, hardly ever early: the video opens before. */
const MOMENT_LEAD_S = 3;

/** A moment of a video: its link, just before what is said at that time. */
export function youtubeMomentUrl(id: string, seconds: number): string {
  return `${youtubeVideoUrl(id)}&t=${Math.max(0, Math.floor(seconds - MOMENT_LEAD_S))}s`;
}

/** The most videos read in one call: the YouTube Data API reads 50 at a time. */
export const YOUTUBE_VIDEOS_MAX = 50;

export const youtubeVideosRequestSchema = z.object({
  ids: z
    .array(z.string().regex(/^[\w-]{11}$/))
    .min(1)
    .max(YOUTUBE_VIDEOS_MAX),
});
export type YoutubeVideosRequest = z.infer<typeof youtubeVideosRequestSchema>;

/**
 * What the AI cannot watch: a private or unlisted video (only public ones), or a live that is
 * not over (its length is not known).
 */
export const YOUTUBE_VIDEO_BLOCKERS = ['private', 'live'] as const;
export type YoutubeVideoBlocker = (typeof YOUTUBE_VIDEO_BLOCKERS)[number];

export const youtubeVideoSchema = z.object({
  video_id: z.string().regex(/^[\w-]{11}$/),
  title: z.string(),
  duration_s: z.number().nonnegative(),
  /** Its description on YouTube, shortened: the notes of a video imported alone. */
  description: z.string().max(PLAYLIST_DESCRIPTION_CHARS).optional(),
  /** Why it cannot be transcribed; null when it can. */
  blocker: z.enum(YOUTUBE_VIDEO_BLOCKERS).nullable(),
});
export type YoutubeVideo = z.infer<typeof youtubeVideoSchema>;

/** The videos found, in the order asked; a video not found (deleted) is left out. */
export const youtubeVideosSchema = z.object({ videos: z.array(youtubeVideoSchema) });
export type YoutubeVideos = z.infer<typeof youtubeVideosSchema>;

/** What the import of one video made: its lesson, new or already there (then in the space too). */
export const videoImportSchema = z.object({
  entry_id: z.uuid(),
  type_id: z.uuid(),
  added: z.boolean(),
});
export type VideoImport = z.infer<typeof videoImportSchema>;
