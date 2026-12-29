import { EMPTY_VIEW_CONFIG, type EntryType, type ViewConfig } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import type { SpaceEntry } from '@/data/repo';
import {
  applyView,
  cellText,
  coverUrl,
  filterOps,
  firstEntries,
  groupableColumns,
  isActiveFilter,
  nextSort,
  referencedEntryIds,
  viewColumns,
  visibleColumns,
  type ViewContext,
} from '@/views/engine';

const KANA = '5c0e9d1a-8b7f-4a2e-9c3d-1e6f2a7b8c90';
const KANJI = '6d1f0e2b-9c8a-4b3f-8d4e-2f7a3b8c9d01';

const game: EntryType = {
  id: '0b6f2a5e-4c1d-4e8a-9f3b-2d7c6e1a9b40',
  name: 'Jeu',
  icon: 'gamepad-2',
  color: null,
  system_kind: null,
  app: null,
  display: {},
  template: null,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  fields: [
    {
      key: 'statut',
      label: 'Statut',
      kind: 'status',
      options: [
        { value: 'backlog', label: 'Backlog' },
        { value: 'en_cours', label: 'En cours' },
        { value: 'fini', label: 'Fini' },
      ],
    },
    { key: 'note', label: 'Note', kind: 'rating20' },
    { key: 'cent', label: '100 %', kind: 'checkbox' },
    {
      key: 'plateformes',
      label: 'Plateformes',
      kind: 'multi_select',
      options: [
        { value: 'switch', label: 'Switch 2' },
        { value: 'pc', label: 'PC' },
      ],
    },
    { key: 'fin', label: 'Date de fin', kind: 'date' },
    { key: 'avis', label: 'Avis', kind: 'long_text' },
    { key: 'chapitre', label: 'Chapitre', kind: 'entry_ref' },
    { key: 'bande', label: 'Bande-annonce', kind: 'youtube' },
  ],
};
const notion: EntryType = {
  ...game,
  id: '7e2a1f3c-0d9b-4c4a-8e5f-3a8b4c9d0e12',
  name: 'Notion',
  fields: [],
};

// Each entry made before the previous one: the first is the latest changed.
let tick = 0;
function entry(title: string, fields: Record<string, unknown> = {}, type = game): SpaceEntry {
  tick += 1;
  const at = new Date(Date.UTC(2026, 11, 20 - tick, 10)).toISOString();
  return {
    id: crypto.randomUUID(),
    type_id: type.id,
    title,
    fields,
    created_at: at,
    updated_at: at,
  };
}

const zelda = entry('Zelda', {
  statut: 'fini',
  note: 17,
  cent: true,
  plateformes: ['switch'],
  fin: '2026-03-02',
  avis: 'Une aventure immense, très réussie.',
  chapitre: KANJI,
});
const hades = entry('Hades', { statut: 'en_cours', note: 19, plateformes: ['pc', 'switch'] });
const celeste = entry('Celeste', { statut: 'backlog', chapitre: KANA });
const ori = entry('Ori', { note: 15, statut: 'inconnu' });
const memo = entry('Mémo', {}, notion);
const entries = [memo, ori, celeste, hades, zelda];

const context: ViewContext = {
  types: new Map([
    [game.id, game],
    [notion.id, notion],
  ]),
  titleOf: (id) => ({ [KANA]: 'Les kana', [KANJI]: 'Les kanji' })[id],
};
const columns = viewColumns(game);

function titles(config: Partial<ViewConfig>, typeId: string | null = game.id) {
  const result = applyView(
    entries,
    { typeId, config: { ...EMPTY_VIEW_CONFIG, ...config } },
    typeId ? columns : viewColumns(null),
    context,
  );
  return result.groups.map((group) => [group.label, group.entries.map((item) => item.title)]);
}

describe('views', () => {
  it('shows the title first, the type only when several are shown, then fields and dates', () => {
    expect(viewColumns(null).map((column) => column.key)).toEqual([
      '$title',
      '$type',
      '$updated',
      '$created',
    ]);
    expect(columns.map((column) => column.key)).toEqual([
      '$title',
      'statut',
      'note',
      'cent',
      'plateformes',
      'fin',
      'avis',
      'chapitre',
      'bande',
      '$updated',
      '$created',
    ]);
    expect(visibleColumns(columns, ['$title', 'avis', '$created']).map((c) => c.key)).not.toContain(
      'avis',
    );
    expect(visibleColumns(columns, ['$title']).map((c) => c.key)).toContain('$title');
  });

  it('shows the entries of its type, the latest changed first by default', () => {
    expect(titles({})).toEqual([['', ['Zelda', 'Hades', 'Celeste', 'Ori']]]);
    expect(titles({}, null)).toEqual([['', ['Zelda', 'Hades', 'Celeste', 'Ori', 'Mémo']]]);
  });

  it('sorts by a field, empty values last both ways', () => {
    expect(titles({ sort: { key: 'note', dir: 'desc' } })).toEqual([
      ['', ['Hades', 'Zelda', 'Ori', 'Celeste']],
    ]);
    expect(titles({ sort: { key: 'note', dir: 'asc' } })).toEqual([
      ['', ['Ori', 'Zelda', 'Hades', 'Celeste']],
    ]);
    // A status sorts in the order of its options; an old value reads as empty.
    expect(titles({ sort: { key: 'statut', dir: 'asc' } })).toEqual([
      ['', ['Celeste', 'Hades', 'Zelda', 'Ori']],
    ]);
    expect(titles({ sort: { key: '$title', dir: 'asc' } }, null)).toEqual([
      ['', ['Celeste', 'Hades', 'Mémo', 'Ori', 'Zelda']],
    ]);
    expect(titles({ sort: { key: 'chapitre', dir: 'asc' } })).toEqual([
      ['', ['Celeste', 'Zelda', 'Hades', 'Ori']],
    ]);
  });

  it('cycles the sort of a column header: increasing, decreasing, none', () => {
    expect(nextSort(null, 'note')).toEqual({ key: 'note', dir: 'asc' });
    expect(nextSort({ key: 'note', dir: 'asc' }, 'note')).toEqual({ key: 'note', dir: 'desc' });
    expect(nextSort({ key: 'note', dir: 'desc' }, 'note')).toBeNull();
    expect(nextSort({ key: 'note', dir: 'desc' }, 'statut')).toEqual({ key: 'statut', dir: 'asc' });
  });

  it('filters on every condition at once', () => {
    expect(titles({ filters: [{ key: 'statut', op: 'is', value: ['en_cours', 'fini'] }] })).toEqual(
      [['', ['Zelda', 'Hades']]],
    );
    expect(
      titles({
        filters: [
          { key: 'note', op: 'gte', value: 16 },
          { key: 'plateformes', op: 'has', value: ['pc'] },
        ],
      }),
    ).toEqual([['', ['Hades']]]);
    expect(titles({ filters: [{ key: 'cent', op: 'unchecked' }] })).toEqual([
      ['', ['Hades', 'Celeste', 'Ori']],
    ]);
    expect(titles({ filters: [{ key: 'avis', op: 'contains', value: 'REUSSIE' }] })).toEqual([
      ['', ['Zelda']],
    ]);
    expect(titles({ filters: [{ key: 'fin', op: 'lte', value: '2026-06-30' }] })).toEqual([
      ['', ['Zelda']],
    ]);
    expect(titles({ filters: [{ key: 'chapitre', op: 'empty' }] })).toEqual([
      ['', ['Hades', 'Ori']],
    ]);
    expect(titles({ filters: [{ key: '$type', op: 'is', value: [notion.id] }] }, null)).toEqual([
      ['', ['Mémo']],
    ]);
    expect(titles({ filters: [{ key: '$title', op: 'contains', value: 'memo' }] }, null)).toEqual([
      ['', ['Mémo']],
    ]);
  });

  it('leaves aside a filter being written, or on a field gone', () => {
    expect(isActiveFilter({ key: 'statut', op: 'is', value: [] }, columns)).toBe(false);
    expect(isActiveFilter({ key: 'note', op: 'gte' }, columns)).toBe(false);
    expect(isActiveFilter({ key: 'gone', op: 'empty' }, columns)).toBe(false);
    expect(isActiveFilter({ key: 'note', op: 'contains', value: 'x' }, columns)).toBe(false);
    expect(titles({ filters: [{ key: 'statut', op: 'is', value: [] }] })).toEqual([
      ['', ['Zelda', 'Hades', 'Celeste', 'Ori']],
    ]);
  });

  it('offers the conditions that fit each column', () => {
    const ops = (key: string) =>
      filterOps(columns.find((column) => column.key === key) ?? columns[0]!);
    expect(ops('statut')).toEqual(['is', 'empty', 'not_empty']);
    expect(ops('cent')).toEqual(['checked', 'unchecked']);
    expect(ops('fin')).toEqual(['gte', 'lte', 'empty', 'not_empty']);
    expect(ops('$title')).toEqual(['contains']);
  });

  it('shows the first entries of a result, a group cut keeping its whole count (plan, line 56)', () => {
    const result = applyView(
      entries,
      { typeId: game.id, config: { ...EMPTY_VIEW_CONFIG, group_by: 'cent' } },
      columns,
      context,
    );
    const shown = (limit: number) =>
      firstEntries(result, limit).groups.map((group) => [
        group.label,
        group.entries.map((item) => item.title),
        group.total,
      ]);
    expect(shown(2)).toEqual([
      ['Coché', ['Zelda'], undefined],
      ['Non coché', ['Hades'], 3],
    ]);
    expect(shown(1)).toEqual([['Coché', ['Zelda'], undefined]]);
    expect(shown(24)).toEqual([
      ['Coché', ['Zelda'], undefined],
      ['Non coché', ['Hades', 'Celeste', 'Ori'], undefined],
    ]);
    expect(firstEntries(result, 2).count).toBe(4);
  });

  it('groups in the order of the options, the empty group last', () => {
    expect(titles({ group_by: 'statut', sort: { key: '$title', dir: 'asc' } })).toEqual([
      ['Backlog', ['Celeste']],
      ['En cours', ['Hades']],
      ['Fini', ['Zelda']],
      ['Non renseigné', ['Ori']],
    ]);
    expect(titles({ group_by: 'cent' })).toEqual([
      ['Coché', ['Zelda']],
      ['Non coché', ['Hades', 'Celeste', 'Ori']],
    ]);
    expect(titles({ group_by: 'chapitre' })).toEqual([
      ['Les kana', ['Celeste']],
      ['Les kanji', ['Zelda']],
      ['Non renseigné', ['Hades', 'Ori']],
    ]);
    expect(titles({ group_by: '$type' }, null)).toEqual([
      ['Jeu', ['Zelda', 'Hades', 'Celeste', 'Ori']],
      ['Notion', ['Mémo']],
    ]);
    // Not a column one groups by: the view stays in one piece.
    expect(titles({ group_by: 'note' })).toHaveLength(1);
    expect(groupableColumns(columns).map((column) => column.key)).toEqual([
      'statut',
      'cent',
      'chapitre',
    ]);
  });

  it('writes the values of the cells', () => {
    const cell = (key: string, item = zelda) =>
      cellText(
        item,
        columns.find((column) => column.key === key)!,
        context,
      );
    expect(cell('statut')).toBe('Fini');
    expect(cell('note')).toBe('17 / 20');
    expect(cell('plateformes')).toBe('Switch 2');
    expect(cell('chapitre')).toBe('Les kanji');
    expect(cell('cent')).toBe('Oui');
    expect(cell('bande')).toBeNull();
    expect(referencedEntryIds(entries, columns).sort()).toEqual([KANA, KANJI].sort());
  });

  it('covers a card with a YouTube thumbnail or a picture link', () => {
    const youtube = game.fields.find((def) => def.key === 'bande')!;
    expect(coverUrl(youtube, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );
    expect(coverUrl(youtube, 'https://youtu.be/dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );
    const link = { key: 'image', label: 'Image', kind: 'url' as const };
    expect(coverUrl(link, 'https://example.com/zelda.JPG?width=400')).toBe(
      'https://example.com/zelda.JPG?width=400',
    );
    expect(coverUrl(link, 'https://example.com/zelda')).toBeNull();
    expect(coverUrl(link, 'javascript:alert(1)')).toBeNull();
  });
});
