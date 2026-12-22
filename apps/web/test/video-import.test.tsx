import type { TranscribeVideoRequest, YoutubeVideo } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetTranscriptions } from '../src/entry/transcription';
import { newRepo, renderApp } from './render';

// Import of one YouTube video (lot added to step 4): a « Leçon vidéo » of the space, transcribed if
// wanted.

const ZOO: YoutubeVideo = {
  video_id: 'jNQXAC9IVRw',
  title: 'Me at the zoo',
  duration_s: 19,
  description: 'The first video on YouTube.',
  blocker: null,
};

async function japanese() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
  return { repo, space };
}

async function openImport(user: ReturnType<typeof renderApp>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Plus' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Importer une vidéo YouTube' }));
  return within(await screen.findByRole('dialog', { name: 'Importer une vidéo YouTube' }));
}

afterEach(() => {
  resetTranscriptions();
});

describe('import of one YouTube video', () => {
  it('makes a video lesson of the space, with its notes, and transcribes it', async () => {
    const { repo, space } = await japanese();
    const youtubeVideos = vi.fn((_ids: string[]) => Promise.resolve([ZOO]));
    const transcribeVideo = vi.fn((request: TranscribeVideoRequest) =>
      Promise.resolve({
        language: 'en',
        segments: [{ start_s: request.start_s + 1, end_s: request.end_s, text: 'The elephants.' }],
      }),
    );
    const { user, router } = renderApp(`/espaces/${space.id}`, repo, {
      youtubeVideos,
      transcribeVideo,
    });

    const dialog = await openImport(user);
    await user.type(dialog.getByLabelText('Adresse de la vidéo'), 'https://example.com/zoo');
    await user.click(dialog.getByRole('button', { name: 'Lire la vidéo' }));
    expect(dialog.getByText('Cette adresse n’est pas celle d’une vidéo YouTube.')).toBeTruthy();
    expect(youtubeVideos).not.toHaveBeenCalled();

    await user.clear(dialog.getByLabelText('Adresse de la vidéo'));
    await user.type(dialog.getByLabelText('Adresse de la vidéo'), 'https://youtu.be/jNQXAC9IVRw');
    await user.click(dialog.getByRole('button', { name: 'Lire la vidéo' }));
    const preview = within(await screen.findByRole('dialog', { name: 'Me at the zoo' }));
    expect(youtubeVideos).toHaveBeenCalledWith([ZOO.video_id]);
    expect(preview.getByText('Durée : 0 min')).toBeTruthy();
    expect(preview.getByText('The first video on YouTube.')).toBeTruthy();
    expect(
      preview.getByRole<HTMLInputElement>('checkbox', { name: 'Transcrire la vidéo' }).checked,
    ).toBe(true);
    await user.click(preview.getByRole('button', { name: 'Importer la leçon' }));

    // The lesson opens, and its transcript is made there.
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/fiches\//));
    const id = router.state.location.pathname.split('/').at(-1) ?? '';
    await waitFor(() => expect(transcribeVideo).toHaveBeenCalledTimes(1));
    await waitFor(async () =>
      expect((await repo.listTranscripts(id))[0]).toMatchObject({
        source_ref: ZOO.video_id,
        status: 'done',
      }),
    );
    const entry = await repo.getEntry(id);
    expect(entry?.fields).toEqual({
      video: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      vue: false,
    });
    expect(entry?.content_text).toBe('The first video on YouTube.');
    expect(entry?.space_ids).toEqual([space.id]);
  });

  it('imports an unlisted video without its transcript, and the same video only once', async () => {
    const { repo, space } = await japanese();
    const unlisted: YoutubeVideo = { ...ZOO, blocker: 'private', description: undefined };
    const youtubeVideos = vi.fn((_ids: string[]) => Promise.resolve([unlisted]));
    const transcribeVideo = vi.fn();
    const { user, router } = renderApp(`/espaces/${space.id}`, repo, {
      youtubeVideos,
      transcribeVideo,
    });

    for (let time = 0; time < 2; time += 1) {
      const dialog = await openImport(user);
      await user.type(
        dialog.getByLabelText('Adresse de la vidéo'),
        'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=5s',
      );
      await user.click(dialog.getByRole('button', { name: 'Lire la vidéo' }));
      const preview = within(await screen.findByRole('dialog', { name: 'Me at the zoo' }));
      const box = preview.getByRole<HTMLInputElement>('checkbox', { name: 'Transcrire la vidéo' });
      expect(box.checked).toBe(false);
      expect(box.disabled).toBe(true);
      expect(preview.getByText(/n’est pas publique/)).toBeTruthy();
      await user.click(preview.getByRole('button', { name: 'Importer la leçon' }));
      await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/fiches\//));
      await router.navigate(`/espaces/${space.id}`);
      await screen.findByRole('heading', { level: 1, name: 'Japonais' });
    }

    expect(transcribeVideo).not.toHaveBeenCalled();
    const lessons = (await repo.listSpaceEntries(space.id)).filter(
      (entry) => entry.title === 'Me at the zoo',
    );
    expect(lessons).toHaveLength(1);
  });

  it('says when the video cannot be found', async () => {
    const { repo, space } = await japanese();
    const { user } = renderApp(`/espaces/${space.id}`, repo, {
      youtubeVideos: () => Promise.resolve([]),
    });
    const dialog = await openImport(user);
    await user.type(dialog.getByLabelText('Adresse de la vidéo'), 'https://youtu.be/jNQXAC9IVRw');
    await user.click(dialog.getByRole('button', { name: 'Lire la vidéo' }));
    expect(
      await dialog.findByText('Vidéo introuvable : elle est peut-être privée ou supprimée.'),
    ).toBeTruthy();
  });
});
