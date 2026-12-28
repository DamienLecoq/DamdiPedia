import { textToDoc } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { createMemoryRepo } from '../src/data/memory-repo';
import { VERSION_PAUSE_MS } from '../src/data/repo';
import { repoContract } from './repo-contract';

describe('memory repo', () => {
  repoContract(() => {
    const repo = createMemoryRepo({ systemTypes: true });
    return Promise.resolve({
      repo,
      fileWithAi: (input) => repo.fileCaptureWithAi(input),
      storeEntryProposals: (input) => repo.storeEntryProposals(input),
      keepGithubAccount: (account) => {
        repo.keepGithubAccount(account);
        return Promise.resolve();
      },
    });
  });

  // The pause cannot be waited for on the database: its own tests move the clock (history.test.sql).
  it('keeps a version when an entry is changed again after a pause', async () => {
    const repo = createMemoryRepo({ systemTypes: true });
    const space = await repo.createSpace({ name: 'UE5', color: 'blue', description: null });
    const type = await repo.createType({ name: 'Notion', icon: 'book-open', fields: [] });
    const id = await repo.createEntry({ typeId: type.id, spaceIds: [space.id], title: 'Blue' });
    await repo.updateEntry(id, { title: 'Blueprints' });
    repo.passTime(VERSION_PAUSE_MS - 5000);
    await repo.updateEntry(id, { content: textToDoc('Des nœuds.'), content_text: 'Des nœuds.' });
    expect(await repo.listVersions(id)).toEqual([]);

    repo.passTime(VERSION_PAUSE_MS);
    await repo.updateEntry(id, { title: 'Blueprints UE5' });
    await repo.updateEntry(id, { title: 'Blueprints (UE5)' });
    // Saving the same again changes nothing.
    repo.passTime(VERSION_PAUSE_MS);
    await repo.updateEntry(id, { title: 'Blueprints (UE5)' });
    expect(await repo.listVersions(id)).toMatchObject([
      {
        actor: 'user',
        reason: 'edit',
        snapshot: { title: 'Blueprints', content_text: 'Des nœuds.' },
      },
    ]);
  });
});
