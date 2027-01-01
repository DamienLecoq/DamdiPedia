/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as Shared from '@damdipedia/shared';
import type { TranscribeResponse } from '@damdipedia/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetTranscriptions } from '../src/entry/transcription';
import { ApiError, type TranscribeChunk } from '../src/lib/api';
import { newRepo, renderApp } from './render';

// Chunks of 30 s: the course of 74 s is sent in three.
vi.mock('@damdipedia/shared', async (original) => ({
  ...(await original<typeof Shared>()),
  TRANSCRIBE_CHUNK_S: 30,
}));

// jsdom decodes no sound: the chunk is "decoded" as it is, with a mark.
vi.mock('../src/entry/to-wav', () => ({
  SoundError: class SoundError extends Error {},
  toWav: (bytes: Uint8Array<ArrayBuffer>) =>
    Promise.resolve(new Uint8Array([...bytes.slice(0, 4), 0x57])),
}));

const FIXTURES = join(import.meta.dirname, '../../../workers/api/test/fixtures');

function recording(name = 'cours-hiragana.mp4', fixture = 'cours-hiragana.mp4') {
  return new File([readFileSync(join(FIXTURES, fixture))], name, { type: 'video/mp4' });
}

/** The AI's transcript of a chunk: one line at its start, in French. */
function transcribed(chunk: TranscribeChunk): TranscribeResponse {
  return {
    language: 'fr',
    segments: [
      {
        start_s: chunk.startS + 1,
        end_s: chunk.startS + 5,
        text: `Partie à ${Math.round(chunk.startS)} secondes : les hiragana.`,
      },
    ],
  };
}

async function course() {
  const repo = newRepo();
  const japanese = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
  const lesson = await repo.createType({ name: 'Cours', icon: 'book-open', fields: [] });
  const id = await repo.createEntry({
    typeId: lesson.id,
    spaceIds: [japanese.id],
    title: 'Les hiragana',
  });
  return { repo, id };
}

afterEach(() => {
  resetTranscriptions();
});

describe('transcripts of recorded courses', () => {
  it('transcribes a course chunk by chunk, shows it with its times, and finds its moments', async () => {
    const { repo, id } = await course();
    const transcribe = vi.fn((chunk: TranscribeChunk) => Promise.resolve(transcribed(chunk)));
    const { user, router } = renderApp(`/fiches/${id}`, repo, { transcribe });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Transcrire un cours (MP4)' }));
    await user.upload(
      screen.getByLabelText('Transcrire un cours', { selector: 'input' }),
      recording(),
    );

    const section = await screen.findByRole('region', { name: 'Transcriptions (1)' });
    expect(await within(section).findByText('1:13 · français')).toBeTruthy();
    await waitFor(() => expect(transcribe).toHaveBeenCalledTimes(3));
    expect(transcribe.mock.calls.map(([chunk]) => Math.round(chunk.startS))).toEqual([0, 30, 60]);
    // Only the sound is sent, decoded as a WAV; the language heard first is kept for the next ones.
    expect(transcribe.mock.calls[0]?.[0]).toMatchObject({
      mimeType: 'audio/wav',
      language: null,
      topic: 'Les hiragana',
    });
    expect(transcribe.mock.calls[0]?.[0].bytes.at(-1)).toBe(0x57);
    expect(transcribe.mock.calls[2]?.[0].language).toBe('fr');
    await waitFor(async () => expect((await repo.listTranscripts(id))[0]?.status).toBe('done'));

    await user.click(within(section).getByRole('button', { name: /^cours-hiragana\.mp4/ }));
    const lines = await within(section).findAllByRole('listitem');
    expect(lines.map((line) => line.textContent)).toEqual(
      expect.arrayContaining([
        '0:01Partie à 0 secondes : les hiragana.',
        '0:31Partie à 30 secondes : les hiragana.',
      ]),
    );

    await router.navigate('/chercher?q=hiragana');
    const moment = await screen.findByRole('link', { name: /cours-hiragana\.mp4, 0:31/ });
    await user.click(moment);
    await waitFor(() => expect(router.state.location.search).toContain('t=31'));
    const shown = await screen.findByText('Partie à 30 secondes : les hiragana.');
    expect(shown.closest('li')?.className).toContain('ring-primary');
  });

  it('keeps what is done when a chunk fails, and tries again from there', async () => {
    const { repo, id } = await course();
    let busy = true;
    const transcribe = vi.fn((chunk: TranscribeChunk) => {
      if (chunk.startS >= 30 && busy) {
        busy = false;
        return Promise.reject(new ApiError('ai_busy', 'L’IA est très demandée.'));
      }
      return Promise.resolve(transcribed(chunk));
    });
    const { user } = renderApp(`/fiches/${id}`, repo, { transcribe });
    await screen.findByRole('textbox', { name: 'Titre' });

    // A recording dropped on the page is transcribed, not added to the files.
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: { types: ['Files'], files: [recording()] },
    });
    fireEvent(window, drop);

    const problem = await screen.findByText(/Le morceau 2 sur 3 a échoué\./);
    expect(problem.textContent).toContain('L’IA est très demandée.');
    expect(problem.textContent).toContain('Ce qui est déjà transcrit est gardé.');
    expect((await repo.listTranscripts(id))[0]?.done_s).toBeCloseTo(30, 0);
    expect(screen.queryByRole('region', { name: /Fichiers/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(async () => expect((await repo.listTranscripts(id))[0]?.status).toBe('done'));
    expect(transcribe.mock.calls.map(([chunk]) => Math.round(chunk.startS))).toEqual([
      0, 30, 30, 60,
    ]);
  });

  it('goes on with a transcript stopped halfway, once the same recording is picked again', async () => {
    const { repo, id } = await course();
    const started = await repo.startTranscript({
      entryId: id,
      name: 'cours-hiragana.mp4',
      kind: 'mp4',
      durationS: 74.07,
    });
    await repo.saveTranscriptPart(started.id, {
      fromS: 0,
      segments: [{ start_s: 1, end_s: 4, text: 'Bonjour à tous.' }],
      doneS: 30,
      last: false,
      language: 'fr',
    });
    const transcribe = vi.fn((chunk: TranscribeChunk) => Promise.resolve(transcribed(chunk)));
    const { user } = renderApp(`/fiches/${id}`, repo, { transcribe });

    const section = await screen.findByRole('region', { name: 'Transcriptions (1)' });
    expect(
      await within(section).findByText(/Transcription interrompue à 0:30 sur 1:14\./),
    ).toBeTruthy();
    const input = screen.getByLabelText('Transcrire un cours', { selector: 'input' });

    // Another recording is refused: it does not last as long.
    await user.click(within(section).getByRole('button', { name: 'Reprendre' }));
    await user.upload(input, recording('autre.mp4', 'aac.mp4'));
    expect(await screen.findByText(/Ce n’est pas le même enregistrement/)).toBeTruthy();
    expect(transcribe).not.toHaveBeenCalled();

    await user.click(within(section).getByRole('button', { name: 'Reprendre' }));
    await user.upload(input, recording());
    await waitFor(async () => expect((await repo.listTranscripts(id))[0]?.status).toBe('done'));
    expect(transcribe.mock.calls.map(([chunk]) => Math.round(chunk.startS))).toEqual([30, 60]);
    expect(transcribe.mock.calls[0]?.[0].language).toBe('fr');
    expect((await repo.transcriptLines(started.id))[0]?.text).toBe('Bonjour à tous.');
  });

  it('says why a recording cannot be transcribed', async () => {
    const { repo, id } = await course();
    const { user } = renderApp(`/fiches/${id}`, repo, { transcribe: vi.fn() });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Transcrire un cours (MP4)' }));
    const input = screen.getByLabelText('Transcrire un cours', { selector: 'input' });
    await user.upload(input, recording('muet.mp4', 'silent.mp4'));
    expect(await screen.findByText('« muet.mp4 » n’a pas de son à transcrire.')).toBeTruthy();
    await user.upload(input, recording('opus.mp4', 'opus.mp4'));
    expect(await screen.findByText(/Le son de « opus\.mp4 » est dans un format/)).toBeTruthy();
    expect(await repo.listTranscripts(id)).toEqual([]);

    await user.click(screen.getAllByRole('button', { name: 'Fermer' })[0] as HTMLElement);
    await waitFor(() => expect(screen.queryByText(/muet\.mp4/)).toBeNull());
  });

  it('deletes a transcript after a confirmation', async () => {
    const { repo, id } = await course();
    const started = await repo.startTranscript({
      entryId: id,
      name: 'Vieux cours.mp4',
      kind: 'mp4',
      durationS: 600,
    });
    await repo.saveTranscriptPart(started.id, {
      fromS: 0,
      segments: [{ start_s: 0, end_s: 4, text: 'Bonjour.' }],
      doneS: 600,
      last: true,
      language: 'fr',
    });
    const { user } = renderApp(`/fiches/${id}`, repo);

    await user.click(
      await screen.findByRole('button', {
        name: 'Supprimer la transcription de « Vieux cours.mp4 »',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Supprimer la transcription de « Vieux cours.mp4 » ?',
    });
    expect(
      within(dialog).getByText(/Ton enregistrement, lui, n’a jamais quitté ton appareil/),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: /Transcriptions/ })).toBeNull(),
    );
    expect(await repo.listTranscripts(id)).toEqual([]);
  });
});
