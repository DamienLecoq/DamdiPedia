import type {
  TrainingCitation,
  TranscribeResponse,
  TranscribeVideoRequest,
  YoutubeVideo,
} from '@damdipedia/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetTranscriptions } from '../src/entry/transcription';
import { ApiError } from '../src/lib/api';
import { common } from '../src/texts/common';
import { transcriptsText } from '../src/texts/transcripts';
import { newRepo, renderApp } from './render';

// Transcripts of YouTube videos (lot added to step 4): the AI watches a public video from its link,
// ten minutes at a time; the app saves each stretch.

const ZOO: YoutubeVideo = {
  video_id: 'jNQXAC9IVRw',
  title: 'Me at the zoo',
  duration_s: 1250,
  blocker: null,
};

/** The AI's transcript of a stretch: one line at its start. */
function watched(request: TranscribeVideoRequest): TranscribeResponse {
  return {
    language: 'en',
    segments: [
      {
        start_s: request.start_s + 2,
        end_s: request.start_s + 6,
        text: `At ${request.start_s} seconds: the elephants.`,
      },
    ],
  };
}

async function lessonWith(...videoIds: string[]) {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
  const lesson = await repo.createType({
    name: 'Leçon',
    icon: 'tv',
    fields: [{ key: 'video', label: 'Vidéo', kind: 'youtube' }],
  });
  const id = await repo.createEntry({
    typeId: lesson.id,
    spaceIds: [space.id],
    title: 'Me at the zoo',
  });
  const [first, ...others] = videoIds;
  await repo.updateEntry(id, {
    fields: { video: `https://youtu.be/${first}` },
    ...(others.length > 0
      ? {
          content: {
            type: 'doc',
            content: others.map((other) => ({
              type: 'paragraph',
              content: [
                { type: 'text', text: `Voir aussi https://www.youtube.com/watch?v=${other}` },
              ],
            })),
          },
        }
      : {}),
  });
  return { repo, space, id };
}

afterEach(() => {
  resetTranscriptions();
  vi.restoreAllMocks();
});

describe('transcripts of YouTube videos', () => {
  it('offers the transcript of a fiche’s video, and has the AI watch it stretch by stretch', async () => {
    const { repo, id } = await lessonWith(ZOO.video_id);
    const youtubeVideos = vi.fn(() => Promise.resolve([ZOO]));
    const transcribeVideo = vi.fn((request: TranscribeVideoRequest) =>
      Promise.resolve(watched(request)),
    );
    const { user } = renderApp(`/fiches/${id}`, repo, { youtubeVideos, transcribeVideo });

    const section = await screen.findByRole('region', { name: 'Transcriptions (0)' });
    expect(within(section).getByText(/« Me at the zoo » est une vidéo YouTube/)).toBeTruthy();
    await user.click(within(section).getByRole('button', { name: 'Transcrire la vidéo' }));

    await waitFor(() => expect(transcribeVideo).toHaveBeenCalledTimes(2));
    expect(youtubeVideos).toHaveBeenCalledWith([ZOO.video_id]);
    // Two stretches: the last 50 seconds join the second.
    expect(transcribeVideo.mock.calls.map(([request]) => request)).toEqual([
      { video_id: ZOO.video_id, start_s: 0, end_s: 600, language: null, topic: 'Me at the zoo' },
      { video_id: ZOO.video_id, start_s: 600, end_s: 1250, language: 'en', topic: 'Me at the zoo' },
    ]);
    const done = await screen.findByRole('region', { name: 'Transcriptions (1)' });
    expect(within(done).queryByRole('button', { name: 'Transcrire la vidéo' })).toBeNull();
    expect(await within(done).findByText('20:50 · anglais')).toBeTruthy();

    await user.click(within(done).getByRole('button', { name: /^Me at the zoo/ }));
    expect(await within(done).findByText('At 600 seconds: the elephants.')).toBeTruthy();
    // Each time opens the video there, three seconds before.
    expect(within(done).getByRole('link', { name: '10:02' }).getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=599s',
    );
    const [transcript] = await repo.listTranscripts(id);
    expect(transcript).toMatchObject({ source_ref: ZOO.video_id, status: 'done', done_s: 1250 });
  });

  /** A quiz on a lesson whose video is transcribed, one line a minute; its first question cites it. */
  async function quizCiting(
    where: (transcriptId: string) => Pick<TrainingCitation, 'start_s' | 'transcript_id'>,
  ) {
    const { repo, space, id } = await lessonWith(ZOO.video_id);
    const transcript = await repo.startTranscript({
      entryId: id,
      name: ZOO.title,
      kind: 'youtube',
      sourceRef: ZOO.video_id,
      durationS: ZOO.duration_s,
    });
    await repo.saveTranscriptPart(transcript.id, {
      fromS: 0,
      language: 'en',
      doneS: ZOO.duration_s,
      last: true,
      segments: Array.from({ length: 20 }, (_, n) => ({
        start_s: n * 60 + 2,
        end_s: n * 60 + 58,
        text: `Minute ${n}: the elephants.`,
      })),
    });
    const training = await repo.startTraining({
      spaceId: space.id,
      title: 'QCM : le zoo',
      format: 'mcq',
      generator: 'ai',
      knowledge: 'base',
      targetIds: [id],
      items: [
        {
          kind: 'mcq',
          prompt: { text: 'Quels animaux voit-on ?', choices: ['Des éléphants', 'Des lions'] },
          expected: { choice: 0 },
          targets: [],
          citations: [{ entry_id: id, label: 'Me at the zoo, 12:02', ...where(transcript.id) }],
        },
      ],
    });
    return { repo, id, training };
  }

  it.each([
    ['its moment', (id: string) => ({ transcript_id: id, start_s: 722.4 })],
    // A training made before 2027, or a video transcribed again since: the only transcript there is.
    ['its time only', () => ({ start_s: 722.4 })],
    [
      'a transcript that is gone',
      () => ({ transcript_id: '00000000-0000-4000-8000-0000000000aa', start_s: 722.4 }),
    ],
  ])('leads from an exercise to the video at the right time: %s', async (_name, where) => {
    const { repo, id, training } = await quizCiting(where);
    const { user, router } = renderApp(`/entrainements/${training}`, repo);

    await user.click(await screen.findByRole('radio', { name: 'Des éléphants' }));
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    await user.click(await screen.findByRole('link', { name: '« Me at the zoo, 12:02 »' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${id}`));
    const line = (await screen.findByText('Minute 12: the elephants.')).closest('li');
    expect(line?.className).toContain('ring-primary');
    // One link says it in words, on that line only.
    const video = screen.getByRole('link', { name: 'Ouvrir la vidéo à 12:02' });
    expect(line?.contains(video)).toBe(true);
    expect(video.getAttribute('href')).toBe('https://www.youtube.com/watch?v=jNQXAC9IVRw&t=719s');
  });

  it('stops the videos waiting once the quota of the day is spent, and goes on when asked', async () => {
    const other = 'bbbbbbbbbbb';
    const { repo, id } = await lessonWith(ZOO.video_id, other);
    const youtubeVideos = vi.fn(() =>
      Promise.resolve([
        { ...ZOO, duration_s: 300 },
        { ...ZOO, video_id: other, title: 'Autre leçon', duration_s: 300 },
      ]),
    );
    const transcribeVideo = vi.fn((_request: TranscribeVideoRequest): Promise<TranscribeResponse> =>
      Promise.reject(new ApiError('ai_quota', 'Quota IA du jour atteint (retour vers 9 h).')),
    );
    const { user } = renderApp(`/fiches/${id}`, repo, { youtubeVideos, transcribeVideo });

    const section = await screen.findByRole('region', { name: 'Transcriptions (0)' });
    await user.click(within(section).getByRole('button', { name: 'Transcrire les 2 vidéos' }));
    const failed = await screen.findAllByText(/Quota IA du jour atteint/);
    expect(failed).toHaveLength(2);
    // Only the first video was sent: the second waits for the next day.
    expect(transcribeVideo).toHaveBeenCalledTimes(1);

    transcribeVideo.mockImplementation((request: TranscribeVideoRequest) =>
      Promise.resolve(watched(request)),
    );
    const [retry] = screen.getAllByRole('button', { name: common.retry });
    await user.click(retry!);
    await waitFor(() => expect(transcribeVideo).toHaveBeenCalledTimes(2));
  });

  it('says why a video cannot be transcribed', async () => {
    const { repo, id } = await lessonWith(ZOO.video_id);
    const youtubeVideos = vi.fn(() => Promise.resolve([{ ...ZOO, blocker: 'private' as const }]));
    const transcribeVideo = vi.fn();
    const { user } = renderApp(`/fiches/${id}`, repo, { youtubeVideos, transcribeVideo });

    const section = await screen.findByRole('region', { name: 'Transcriptions (0)' });
    await user.click(within(section).getByRole('button', { name: 'Transcrire la vidéo' }));
    expect(await screen.findByText(/n’est pas publique/)).toBeTruthy();
    expect(transcribeVideo).not.toHaveBeenCalled();
    expect(await repo.listTranscripts(id)).toEqual([]);
  });

  it('goes on with a video stopped halfway, from its link', async () => {
    const { repo, id } = await lessonWith(ZOO.video_id);
    const transcript = await repo.startTranscript({
      entryId: id,
      name: ZOO.title,
      kind: 'youtube',
      sourceRef: ZOO.video_id,
      durationS: 1250,
    });
    await repo.saveTranscriptPart(transcript.id, {
      fromS: 0,
      segments: [{ start_s: 2, end_s: 6, text: 'All right, so here we are.' }],
      doneS: 600,
      last: false,
      language: 'en',
    });
    const transcribeVideo = vi.fn((request: TranscribeVideoRequest) =>
      Promise.resolve(watched(request)),
    );
    const { user } = renderApp(`/fiches/${id}`, repo, { transcribeVideo });

    const section = await screen.findByRole('region', { name: 'Transcriptions (1)' });
    expect(within(section).getByText(/depuis le lien de la vidéo/)).toBeTruthy();
    await user.click(within(section).getByRole('button', { name: 'Reprendre' }));
    await waitFor(() =>
      expect(transcribeVideo).toHaveBeenCalledWith(
        expect.objectContaining({ start_s: 600, end_s: 1250, language: 'en' }),
      ),
    );
    expect(transcribeVideo).toHaveBeenCalledTimes(1);
  });

  it('says that the video stays on YouTube when its transcript is deleted', async () => {
    const { repo, id } = await lessonWith(ZOO.video_id);
    await repo.startTranscript({
      entryId: id,
      name: ZOO.title,
      kind: 'youtube',
      sourceRef: ZOO.video_id,
      durationS: 1250,
    });
    const { user } = renderApp(`/fiches/${id}`, repo);

    await user.click(
      await screen.findByRole('button', {
        name: 'Supprimer la transcription de « Me at the zoo »',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Supprimer la transcription de « Me at the zoo » ?',
    });
    expect(within(dialog).getByText(/La vidéo, elle, reste sur YouTube/)).toBeTruthy();
    expect(within(dialog).queryByText(/ton appareil/)).toBeNull();
  });
});

describe('a transcript made again', () => {
  /** Forty sentences, one every thirty seconds: « Les éléphants arrivent. », « Les girafes arrivent. »… */
  const SENTENCES = [
    'arrivent',
    'mangent',
    'boivent',
    'jouent',
    'crient',
    'courent',
    'dorment',
    'repartent',
  ].flatMap((doing) =>
    ['éléphants', 'girafes', 'lions', 'singes', 'ours'].map((who) => `Les ${who} ${doing}.`),
  );
  /** The fast model tells them 40 seconds late: past the next one. */
  const lines = (late: number) =>
    SENTENCES.map((text, n) => ({
      start_s: n * 30 + 5 + late,
      end_s: n * 30 + 10 + late,
      text,
    }));
  const LATE = lines(40);
  const RIGHT = lines(0);
  function toldRight(request: TranscribeVideoRequest): TranscribeResponse {
    return {
      language: 'fr',
      segments: RIGHT.filter(
        ({ start_s }) => start_s >= request.start_s && start_s < request.end_s,
      ),
      exact_times: true,
    };
  }

  /** A lesson transcribed by the fast model, and a quiz whose two questions lead to its sentences. */
  async function lateLesson(exactTimes: boolean | undefined = false) {
    const { repo, space, id } = await lessonWith(ZOO.video_id);
    const transcript = await repo.startTranscript({
      entryId: id,
      name: ZOO.title,
      kind: 'youtube',
      sourceRef: ZOO.video_id,
      durationS: ZOO.duration_s,
    });
    await repo.saveTranscriptPart(transcript.id, {
      fromS: 0,
      language: 'fr',
      doneS: ZOO.duration_s,
      last: true,
      segments: LATE,
      exactTimes,
    });
    const training = await repo.startTraining({
      spaceId: space.id,
      title: 'QCM : le zoo',
      format: 'mcq',
      generator: 'ai',
      knowledge: 'base',
      targetIds: [id],
      items: [
        {
          kind: 'mcq',
          prompt: { text: 'Qui boit ?', choices: ['Des girafes', 'Des lièvres'] },
          expected: { choice: 0 },
          targets: [],
          citations: [
            {
              entry_id: id,
              label: 'Me at the zoo, 6:15',
              transcript_id: transcript.id,
              start_s: 375,
            },
          ],
        },
        {
          kind: 'mcq',
          prompt: { text: 'Les éléphants mangent ?', choices: ['Oui', 'Non'] },
          expected: { choice: 0 },
          targets: [],
          citations: [
            {
              entry_id: id,
              label: 'Me at the zoo, 3:15',
              transcript_id: transcript.id,
              start_s: 195,
            },
          ],
        },
      ],
    });
    return { repo, space, id, transcript, training };
  }

  /** The sentence shown, and the moment its link opens the video at. */
  async function shown(moment: string) {
    const link = await screen.findByRole('link', { name: `Ouvrir la vidéo à ${moment}` });
    const line = link.closest('li');
    expect(line?.className).toContain('ring-primary');
    return line?.textContent;
  }
  /** As in the app, a page read a moment ago is not read again unless it is told to. */
  const KEPT = { queries: { retry: false, staleTime: 30_000 } };

  it('is offered where the times may be wrong, and keeps showing the sentence one came for', async () => {
    const { repo, id, transcript, training } = await lateLesson();
    let finish = () => {};
    const transcribeVideo = vi.fn((request: TranscribeVideoRequest) =>
      request.start_s === 0
        ? Promise.resolve(toldRight(request))
        : new Promise<TranscribeResponse>((resolve) => {
            finish = () => resolve(toldRight(request));
          }),
    );
    const { user, router, queryClient } = renderApp(`/entrainements/${training}`, repo, {
      transcribeVideo,
    });
    queryClient.setDefaultOptions(KEPT);
    await user.click(await screen.findByRole('radio', { name: 'Des girafes' }));
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    await user.click(await screen.findByRole('link', { name: '« Me at the zoo, 6:15 »' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${id}`));
    expect(await shown('6:15')).toContain('Les girafes boivent.');

    expect(screen.getByText(transcriptsText.inexact)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Transcrire de nouveau' }));
    await waitFor(() => expect(transcribeVideo).toHaveBeenCalledTimes(2));
    expect(transcribeVideo.mock.calls.map(([request]) => request)).toEqual([
      expect.objectContaining({ start_s: 0, end_s: 600, language: 'fr', exact_only: true }),
      expect.objectContaining({ start_s: 600, end_s: 1250, exact_only: true }),
    ]);
    // Halfway, the one there is still whole, and nothing offers to start again.
    expect(screen.getByText(transcriptsText.againWarning)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Transcrire de nouveau' })).toBeNull();
    expect(await repo.transcriptLines(transcript.id)).toEqual(LATE);

    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    finish();
    // The same sentence, at its time; the link of the page still says the old one. The page does
    // not move by itself: the person may be writing further down.
    expect(await shown('5:35')).toContain('Les girafes boivent.');
    expect(scroll).not.toHaveBeenCalled();
    expect(screen.queryByText(transcriptsText.inexact)).toBeNull();
    expect(await repo.transcriptLines(transcript.id)).toEqual(RIGHT);
    expect(await repo.listTranscripts(id)).toEqual([
      expect.objectContaining({ id: transcript.id, status: 'done', exact_times: true }),
    ]);

    // Another moment of the same page, found since: it is where it says, and comes in sight.
    await act(() => router.navigate(`/fiches/${id}?transcription=${transcript.id}&t=605`));
    expect(await shown('10:05')).toContain('Les éléphants crient.');
    expect(scroll).toHaveBeenCalled();

    // Back to the quiz: what it cites next is at its time too.
    await act(() => router.navigate(`/entrainements/${training}`));
    await user.click(await screen.findByRole('radio', { name: 'Oui' }));
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    await user.click(await screen.findByRole('link', { name: '« Me at the zoo, 2:35 »' }));
    expect(await shown('2:35')).toContain('Les éléphants mangent.');
  });

  it('moves the things to know that lead to it, on a page already read too', async () => {
    const { repo, space, id, transcript } = await lateLesson();
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Animaux' });
    await repo.applySourcePath(space.id, id, [
      {
        id: crypto.randomUUID(),
        existing_id: skill,
        title: 'Animaux',
        part_of: null,
        after: [],
        items: [
          {
            label: 'Ce que boit une girafe',
            existing_item_id: null,
            resources: [
              {
                entry_id: id,
                file_id: null,
                page: null,
                transcript_id: transcript.id,
                start_s: 375,
                label: '',
              },
            ],
            general: false,
          },
        ],
      },
    ]);
    const { user, router, queryClient } = renderApp(
      `/espaces/${space.id}?competence=${skill}`,
      repo,
      { transcribeVideo: (request) => Promise.resolve(toldRight(request)) },
    );
    queryClient.setDefaultOptions(KEPT);
    const [late] = await screen.findAllByRole('link', { name: 'Me at the zoo, 6:15' });
    await user.click(late as HTMLElement);
    await user.click(await screen.findByRole('button', { name: 'Transcrire de nouveau' }));
    expect(await shown('5:35')).toContain('Les girafes boivent.');
    await act(() => router.navigate(-1));
    const moved = await screen.findAllByRole('link', { name: 'Me at the zoo, 5:35' });
    expect(moved[0]?.getAttribute('href')).toBe(
      `/fiches/${id}?transcription=${transcript.id}&t=335`,
    );
    expect(screen.queryByRole('link', { name: 'Me at the zoo, 6:15' })).toBeNull();
  });

  it('keeps the one there when a stretch fails, and goes on from that stretch', async () => {
    const { repo, id, transcript } = await lateLesson(undefined);
    let busy = true;
    const transcribeVideo = vi.fn((request: TranscribeVideoRequest) =>
      request.start_s > 0 && busy
        ? Promise.reject(new ApiError('ai_busy', 'L’IA est surchargée.'))
        : Promise.resolve(toldRight(request)),
    );
    const { user } = renderApp(`/fiches/${id}`, repo, { transcribeVideo });
    await user.click(await screen.findByRole('button', { name: /^Me at the zoo/ }));
    await user.click(await screen.findByRole('button', { name: 'Transcrire de nouveau' }));
    expect(
      await screen.findByText(
        /Le morceau 2 sur 2 a échoué. L’IA est surchargée. L’ancienne transcription reste là./,
      ),
    ).toBeTruthy();
    expect(await repo.transcriptLines(transcript.id)).toEqual(LATE);

    busy = false;
    await user.click(screen.getByRole('button', { name: common.retry }));
    await waitFor(async () => expect((await repo.listTranscripts(id))[0]?.exact_times).toBe(true));
    expect(transcribeVideo.mock.calls.map(([request]) => request.start_s)).toEqual([0, 600, 600]);
    expect(await repo.transcriptLines(transcript.id)).toEqual(RIGHT);
  });

  it('does not give way to one that stopped on the way', async () => {
    const { repo, id, transcript } = await lateLesson();
    let whole = false;
    const transcribeVideo = vi.fn((request: TranscribeVideoRequest) => {
      const answer = toldRight(request);
      const kept = whole ? answer.segments : answer.segments.slice(0, 9);
      return Promise.resolve({ ...answer, segments: kept });
    });
    const { user } = renderApp(`/fiches/${id}`, repo, { transcribeVideo });
    await user.click(await screen.findByRole('button', { name: /^Me at the zoo/ }));
    await user.click(await screen.findByRole('button', { name: 'Transcrire de nouveau' }));
    expect(
      await screen.findByText(
        new RegExp(`Le morceau 1 sur 2 a échoué. ${transcriptsText.againShort}`),
      ),
    ).toBeTruthy();
    expect(await repo.transcriptLines(transcript.id)).toEqual(LATE);

    // All of it is asked again, not its end only.
    whole = true;
    await user.click(screen.getByRole('button', { name: common.retry }));
    await waitFor(async () => expect((await repo.listTranscripts(id))[0]?.exact_times).toBe(true));
    expect(transcribeVideo.mock.calls.map(([request]) => request.start_s)).toEqual([
      0, 600, 0, 600,
    ]);
  });

  it('out of calls, leaves the videos waiting to the other model', async () => {
    const other = 'bbbbbbbbbbb';
    const { repo, id } = await lateLesson();
    await repo.updateEntry(id, {
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: `Voir https://www.youtube.com/watch?v=${other}` }],
          },
        ],
      },
    });
    let refuse = () => {};
    const transcribeVideo = vi.fn((request: TranscribeVideoRequest) =>
      request.exact_only
        ? new Promise<TranscribeResponse>((_resolve, reject) => {
            refuse = () => reject(new ApiError('ai_quota', 'Quota des modèles précis atteint.'));
          })
        : Promise.resolve(watched(request)),
    );
    const { user } = renderApp(`/fiches/${id}`, repo, {
      youtubeVideos: () =>
        Promise.resolve([{ ...ZOO, video_id: other, title: 'Autre leçon', duration_s: 300 }]),
      transcribeVideo,
    });
    await user.click(await screen.findByRole('button', { name: /^Me at the zoo/ }));
    await user.click(await screen.findByRole('button', { name: 'Transcrire de nouveau' }));
    await user.click(screen.getByRole('button', { name: 'Transcrire la vidéo' }));
    expect(await screen.findByText('En attente…')).toBeTruthy();
    refuse();
    expect(await screen.findByText(/Quota des modèles précis atteint/)).toBeTruthy();
    await waitFor(() =>
      expect(transcribeVideo).toHaveBeenLastCalledWith(
        expect.objectContaining({ video_id: other, start_s: 0 }),
      ),
    );
  });

  it('is not offered for a transcript told right, nor before it is opened', async () => {
    const late = await lateLesson();
    const first = renderApp(`/fiches/${late.id}`, late.repo);
    const row = await screen.findByRole('button', { name: /^Me at the zoo/ });
    expect(screen.queryByRole('button', { name: 'Transcrire de nouveau' })).toBeNull();
    await first.user.click(row);
    expect(screen.getByRole('button', { name: 'Transcrire de nouveau' })).toBeTruthy();
    first.unmount();

    const right = await lateLesson(true);
    const second = renderApp(`/fiches/${right.id}`, right.repo);
    await second.user.click(await screen.findByRole('button', { name: /^Me at the zoo/ }));
    expect(await screen.findByText('Les girafes boivent.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Transcrire de nouveau' })).toBeNull();
    second.unmount();

    // Stopped halfway, it goes on first.
    const half = await lessonWith(ZOO.video_id);
    const { id } = await half.repo.startTranscript({
      entryId: half.id,
      name: ZOO.title,
      kind: 'youtube',
      sourceRef: ZOO.video_id,
      durationS: ZOO.duration_s,
    });
    await half.repo.saveTranscriptPart(id, {
      fromS: 0,
      language: 'fr',
      doneS: 600,
      last: false,
      segments: LATE.filter(({ start_s }) => start_s < 600),
      exactTimes: false,
    });
    const third = renderApp(`/fiches/${half.id}`, half.repo);
    await third.user.click(await screen.findByRole('button', { name: /^Me at the zoo/ }));
    expect(await screen.findByText('Les girafes boivent.')).toBeTruthy();
    expect(screen.getByRole('button', { name: transcriptsText.resume })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Transcrire de nouveau' })).toBeNull();
  });
});

describe('transcripts chosen at the import of a playlist', () => {
  it('transcribes the videos checked, all at once or one by one', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
    const youtubePlaylist = vi.fn(() =>
      Promise.resolve({
        id: 'PLabcdefghij',
        title: 'Cours de japonais !',
        channel: 'Sensei',
        truncated: false,
        videos: [
          { video_id: 'aaaaaaaaaa1', title: 'Leçon 1', position: 1 },
          { video_id: 'aaaaaaaaaa2', title: 'Leçon 2', position: 2 },
          { video_id: 'aaaaaaaaaa3', title: 'Leçon 3', position: 3 },
        ],
      }),
    );
    const youtubeVideos = vi.fn((ids: string[]) =>
      Promise.resolve(ids.map((videoId) => ({ ...ZOO, video_id: videoId, duration_s: 120 }))),
    );
    const transcribeVideo = vi.fn((request: TranscribeVideoRequest) =>
      Promise.resolve(watched(request)),
    );
    const { user } = renderApp(`/espaces/${space.id}`, repo, {
      youtubePlaylist,
      youtubeVideos,
      transcribeVideo,
    });

    await user.click(await screen.findByRole('button', { name: common.more }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Importer une playlist YouTube' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText('Adresse de la playlist'),
      'https://www.youtube.com/playlist?list=PLabcdefghij',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Lire la playlist' }));

    // None at first; all at once, then one left out.
    const box = (title: string) =>
      within(dialog).getByRole<HTMLInputElement>('checkbox', { name: `Transcrire « ${title} »` });
    expect(
      (await within(dialog).findByText('Aucune vidéo à transcrire.')).textContent,
    ).toBeTruthy();
    expect(box('Leçon 1').checked).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Tout cocher' }));
    expect(within(dialog).getByText('3 vidéos à transcrire.')).toBeTruthy();
    await user.click(box('Leçon 2'));
    expect(within(dialog).getByText('2 vidéos à transcrire.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Tout cocher' })).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: 'Importer 3 leçons' }));
    expect(await within(dialog).findByText('Playlist importée')).toBeTruthy();
    expect(within(dialog).getByText(/2 transcriptions lancées/)).toBeTruthy();
    expect(youtubeVideos).toHaveBeenCalledWith(['aaaaaaaaaa1', 'aaaaaaaaaa3']);
    await waitFor(() => expect(transcribeVideo).toHaveBeenCalledTimes(2));
    expect(transcribeVideo.mock.calls.map(([request]) => request.video_id)).toEqual([
      'aaaaaaaaaa1',
      'aaaaaaaaaa3',
    ]);
  });
});
