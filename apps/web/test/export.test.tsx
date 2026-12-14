import { screen, within } from '@testing-library/react';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RepoError } from '../src/data/repo';
import { newRepo, renderApp } from './render';

let downloads: { blob: Blob; name: string }[] = [];

beforeEach(() => {
  downloads = [];
  let lastBlob: Blob | null = null;
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: (blob: Blob) => {
        lastBlob = blob;
        return 'blob:export';
      },
      revokeObjectURL: () => {},
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    if (lastBlob) downloads.push({ blob: lastBlob, name: this.download });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function guitarRepo() {
  const repo = newRepo();
  const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const song = await repo.createType({
    name: 'Morceau',
    icon: 'music',
    fields: [{ key: 'capo', label: 'Capo', kind: 'number' }],
  });
  const id = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Wonderwall',
  });
  await repo.updateEntry(id, { fields: { capo: 2 } });
  const tab = await repo.addFile(
    id,
    new File(['%PDF-1.7 tab'], 'Tab.pdf', { type: 'application/pdf' }),
  );
  return { repo, id, tab };
}

async function unzip(blob: Blob) {
  return unzipSync(new Uint8Array(await blob.arrayBuffer()));
}

describe('export of all the data', () => {
  it('downloads a ZIP with the entries in Markdown, their files and data.json', async () => {
    const { repo } = await guitarRepo();
    const { user } = renderApp('/reglages', repo);

    const card = await screen.findByRole('region', { name: 'Tes données' });
    await user.click(within(card).getByRole('button', { name: 'Tout exporter' }));

    expect(
      await within(card).findByText(/^Export téléchargé : damdipedia-\d{4}-\d{2}-\d{2}\.zip/),
    ).toBeTruthy();
    expect(downloads).toHaveLength(1);
    const [download] = downloads;
    expect(download?.name).toMatch(/^damdipedia-\d{4}-\d{2}-\d{2}\.zip$/);
    const files = await unzip(download!.blob);
    const folder = download!.name.replace(/\.zip$/, '');
    expect(Object.keys(files).sort()).toEqual(
      [
        'LISEZMOI.md',
        'data.json',
        'fiches/Guitare/Wonderwall.md',
        'fiches/Guitare/Wonderwall/Tab.pdf',
      ].map((path) => `${folder}/${path}`),
    );
    expect(strFromU8(files[`${folder}/fiches/Guitare/Wonderwall/Tab.pdf`]!)).toBe('%PDF-1.7 tab');
    const markdown = strFromU8(files[`${folder}/fiches/Guitare/Wonderwall.md`]!);
    expect(markdown).toContain('type: "Morceau"\nespaces:\n  - "Guitare"\nCapo: 2\n');
    expect(markdown).toContain('# Wonderwall');
    expect(markdown).toContain('- [Tab.pdf](Wonderwall/Tab.pdf) · PDF');
    const data = JSON.parse(strFromU8(files[`${folder}/data.json`]!)) as {
      tables: Record<string, unknown[]>;
    };
    expect(data.tables.entries).toHaveLength(1);
    expect(strFromU8(files[`${folder}/LISEZMOI.md`]!)).toContain('1 fiche, 1 fichier joint.');
  });

  it('names the files the storage no longer has, and still exports the rest', async () => {
    const { repo } = await guitarRepo();
    vi.spyOn(repo, 'readFile').mockRejectedValue(new RepoError('not_found'));
    const { user } = renderApp('/reglages', repo);

    const card = await screen.findByRole('region', { name: 'Tes données' });
    await user.click(within(card).getByRole('button', { name: 'Tout exporter' }));

    expect(
      await within(card).findByText(
        '1 fichier joint était introuvable : il est nommé dans LISEZMOI.md, à la racine du ZIP.',
      ),
    ).toBeTruthy();
    const files = await unzip(downloads[0]!.blob);
    const readme = Object.entries(files).find(([path]) => path.endsWith('/LISEZMOI.md'))?.[1];
    expect(strFromU8(readme!)).toContain('- fiches/Guitare/Wonderwall/Tab.pdf');
    expect(Object.keys(files).some((path) => path.endsWith('Tab.pdf'))).toBe(false);
  });

  it('says when the export fails, and tries again', async () => {
    const { repo } = await guitarRepo();
    const exportTables = vi
      .spyOn(repo, 'exportTables')
      .mockRejectedValueOnce(new RepoError('network'));
    const { user } = renderApp('/reglages', repo);

    const card = await screen.findByRole('region', { name: 'Tes données' });
    await user.click(within(card).getByRole('button', { name: 'Tout exporter' }));
    const problem = await within(card).findByRole('alert');
    expect(downloads).toHaveLength(0);

    await user.click(within(problem).getByRole('button', { name: 'Réessayer' }));
    expect(await within(card).findByText(/^Export téléchargé/)).toBeTruthy();
    expect(exportTables).toHaveBeenCalledTimes(2);
    expect(downloads).toHaveLength(1);
  });
});
