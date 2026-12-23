import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TIERS,
  EMPTY_VIEW_CONFIG,
  isBoardKind,
  isBuiltInKey,
  readViewConfig,
  viewConfigSchema,
  tiersOf,
  viewSchema,
} from '../src/views';

describe('view settings', () => {
  it('reads nothing stored as the default settings', () => {
    expect(readViewConfig({})).toEqual(EMPTY_VIEW_CONFIG);
    expect(readViewConfig(null)).toEqual(EMPTY_VIEW_CONFIG);
    expect(readViewConfig([1, 2])).toEqual(EMPTY_VIEW_CONFIG);
  });

  it('keeps what fits and leaves out the rest, part by part', () => {
    expect(
      readViewConfig({
        sort: { key: 'note', dir: 'desc' },
        filters: [
          { key: 'statut', op: 'is', value: ['en_cours'] },
          { key: 'statut', op: 'looks_like' },
          { key: '', op: 'empty' },
        ],
        group_by: 'plateforme',
        hidden: ['$created', '$created', 3],
        cover: '',
      }),
    ).toEqual({
      sort: { key: 'note', dir: 'desc' },
      filters: [{ key: 'statut', op: 'is', value: ['en_cours'] }],
      group_by: 'plateforme',
      hidden: ['$created'],
      cover: null,
    });
    expect(readViewConfig({ sort: { key: 'note', dir: 'up' } }).sort).toBeNull();
  });

  it('keeps at most eight filters', () => {
    const filters = Array.from({ length: 12 }, () => ({ key: 'note', op: 'not_empty' }));
    expect(readViewConfig({ filters }).filters).toHaveLength(8);
  });

  it('tells the built-in columns from the fields', () => {
    expect(isBuiltInKey('$title')).toBe(true);
    expect(isBuiltInKey('title')).toBe(false);
  });

  it('reads a stored view with its settings', () => {
    const view = viewSchema.parse({
      id: '5c0e9d1a-8b7f-4a2e-9c3d-1e6f2a7b8c90',
      space_id: '0b6f2a5e-4c1d-4e8a-9f3b-2d7c6e1a9b40',
      type_id: null,
      name: 'Jeux',
      layout: 'gallery',
      config: { cover: 'couverture' },
      position: 1,
      created_at: '2026-12-14T10:00:00Z',
      updated_at: '2026-12-14T10:00:00Z',
    });
    expect(view.config).toEqual({ ...EMPTY_VIEW_CONFIG, cover: 'couverture' });
  });
});

describe('tiers of a tier list', () => {
  it('reads the tiers saved, leaving out those that do not fit and the same id twice', () => {
    const config = readViewConfig({
      tiers: [
        { id: 's', label: 'Top', color: 'pink' },
        { id: 'x', label: '', color: 'pink' },
        { id: 'a', label: 'A', color: 'red' },
        { id: 's', label: 'Encore', color: 'lime' },
        { id: 'b', label: 'B', color: 'lime' },
      ],
    });
    expect(config.tiers).toEqual([
      { id: 's', label: 'Top', color: 'pink' },
      { id: 'b', label: 'B', color: 'lime' },
    ]);
    expect(tiersOf(config).map((tier) => tier.label)).toEqual(['Top', 'B']);
  });

  it('reads the date of a timeline or a calendar, none when empty', () => {
    expect(readViewConfig({ date_by: 'jouee' }).date_by).toBe('jouee');
    expect(readViewConfig({ date_by: '' })).toEqual(EMPTY_VIEW_CONFIG);
    expect(viewConfigSchema.safeParse({ ...EMPTY_VIEW_CONFIG, date_by: '$created' }).success).toBe(
      true,
    );
  });

  it('falls back on S, A, B, C, D', () => {
    expect(readViewConfig({ tiers: 'S' }).tiers).toBeUndefined();
    expect(tiersOf(readViewConfig({})).map((tier) => tier.label)).toEqual(
      DEFAULT_TIERS.map((tier) => tier.label),
    );
  });

  it('makes columns of a status or a choice only', () => {
    expect(isBoardKind('status')).toBe(true);
    expect(isBoardKind('select')).toBe(true);
    expect(isBoardKind('multi_select')).toBe(false);
    expect(isBoardKind('checkbox')).toBe(false);
  });
});
