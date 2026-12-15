import { screen, within } from '@testing-library/react';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildExportZip } from '../src/export/build-zip';
import {
  importBackup,
  NotABackupError,
  readFolderBackup,
  readZipBackup,
} from '../src/export/import-backup';
import { newRepo, renderApp } from './render';

let downloads: string[] = [];

beforeEach(() => {
  downloads = [];
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:export', revokeObjectURL: () => {} }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** An account with one song and its PDF, and the ZIP « Tout exporter » made of it. */
async function backedUp() {
  const repo = newRepo();
  const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
  const id = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Wonderwall',
  });
  const tab = await repo.addFile(
    id,
    new File(['%PDF-1.7 tab'], 'Tab.pdf', { type: 'application/pdf' }),
  );
  const zip = await buildExportZip(repo);
  const file = new File([zip.blob], zip.name, { type: 'application/zip' });
  return { repo, id, tab, song, guitar, file };
}

async function openImport(repo: ReturnType<typeof newRepo>) {
  const view = renderApp('/reglages', repo);
  const card = await screen.findByRole('region', { name: 'Tes données' });
  await view.user.click(within(card).getByRole('button', { name: 'Importer une sauvegarde' }));
  return { ...view, dialog: await screen.findByRole('dialog') };
}

describe('import of a backup', () => {
  it('brings back an entry deleted for good, with its file, and nothing else', async () => {
    const { repo, id, tab, file } = await backedUp();
    await repo.trashEntry(id);
    await repo.deleteEntryForever(id);

    const { user, dialog } = await openImport(repo);
    await user.upload(within(dialog).getByTestId('import-zip'), file);
    expect(
      await within(dialog).findByText(/1 espace, 1 fiche, 0 séance, 1 fichier joint\./),
    ).toBeTruthy();
    expect(within(dialog).getByRole('radio', { name: /Ajouter ce qui manque/ })).toHaveProperty(
      'checked',
      true,
    );
    await user.click(within(dialog).getByRole('button', { name: 'Ajouter ce qui manque' }));

    expect(
      await within(dialog).findByText('Revenus : 1 fiche ou séance, 0 espace, 1 fichier joint.'),
    ).toBeTruthy();
    expect(downloads).toEqual([]);
    expect((await repo.getEntry(id))?.title).toBe('Wonderwall');
    expect(await (await repo.readFile(tab)).text()).toBe('%PDF-1.7 tab');
  });

  it('says so when nothing was missing', async () => {
    const { repo, file } = await backedUp();
    const { user, dialog } = await openImport(repo);
    await user.upload(within(dialog).getByTestId('import-zip'), file);
    await user.click(await within(dialog).findByRole('button', { name: 'Ajouter ce qui manque' }));
    expect(await within(dialog).findByText(/Rien ne manquait/)).toBeTruthy();
  });

  it('exports the current state before replacing everything', async () => {
    const { repo, song, guitar, file } = await backedUp();
    const later = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Live Forever',
    });

    const { user, dialog } = await openImport(repo);
    await user.upload(within(dialog).getByTestId('import-zip'), file);
    await user.click(await within(dialog).findByRole('radio', { name: /Remplacer tout/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Exporter puis tout remplacer' }));

    expect(
      await within(dialog).findByText(/L’état d’avant est dans tes téléchargements/),
    ).toBeTruthy();
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatch(/^damdipedia-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(await repo.getEntry(later)).toBeNull();
  });

  it('refuses what is not a backup, and lets another one be chosen', async () => {
    const repo = newRepo();
    const { user, dialog } = await openImport(repo);
    const other = new File(
      [zipSync({ 'notes.txt': new TextEncoder().encode('Bonjour') })],
      'notes.zip',
    );
    await user.upload(within(dialog).getByTestId('import-zip'), other);
    expect(
      await within(dialog).findByText(/Ce n’est pas une sauvegarde de DamdiPedia/),
    ).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Choisir un ZIP' })).toBeTruthy();
  });
});

describe('reading a backup', () => {
  it('reads the folder of the backup, wherever data.json sits', async () => {
    const { repo, id, file } = await backedUp();
    const zipped = await readZipBackup(file);
    const named = (content: BlobPart, path: string) => {
      const item = new File([content], path.split('/').at(-1) ?? path);
      Object.defineProperty(item, 'webkitRelativePath', { value: path });
      return item;
    };
    const data = await (await zipped.read('data.json'))?.text();
    const pdf = await zipped.read('fiches/Guitare/Wonderwall/Tab.pdf');
    expect(pdf).not.toBeNull();
    const folder = await readFolderBackup([
      named('# Lisez-moi', 'moi@example.test/LISEZMOI.md'),
      named(data ?? '', 'moi@example.test/data.json'),
      named(pdf ?? '', 'moi@example.test/fiches/Guitare/Wonderwall/Tab.pdf'),
    ]);
    expect(folder.name).toBe('moi@example.test');
    expect(folder.data.tables.entries.map((row) => row.id)).toEqual([id]);

    await repo.trashEntry(id);
    await repo.deleteEntryForever(id);
    const result = await importBackup(repo, folder, 'add');
    expect(result).toMatchObject({ stored: 1, missing: [], counts: { entries: 1 } });
  });

  it('names the files the backup lacks, and still brings back their entries', async () => {
    const { repo, id, file } = await backedUp();
    const zipped = await readZipBackup(file);
    await repo.trashEntry(id);
    await repo.deleteEntryForever(id);
    const result = await importBackup(
      repo,
      {
        ...zipped,
        read: (path) => (path.endsWith('.pdf') ? Promise.resolve(null) : zipped.read(path)),
      },
      'add',
    );
    expect(result).toMatchObject({ stored: 0, missing: ['Tab.pdf'], counts: { entries: 1 } });
  });

  it('refuses a folder without data.json', async () => {
    await expect(readFolderBackup([new File(['x'], 'notes.md')])).rejects.toBeInstanceOf(
      NotABackupError,
    );
  });
});
