import { describe, expect, it } from 'vitest';
import {
  defaultGlobalWidgets,
  defaultSpaceWidgets,
  newWidget,
  readWidgets,
  widgetsSchema,
} from '../src/dashboards';

const SPACE = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a01';

describe('widgets of a dashboard', () => {
  it('reads them with indulgence: a setting that does not hold takes its usual value', () => {
    expect(
      readWidgets([
        { id: 'a', kind: 'number', period: 'year', months: 7, count: 4, space_id: 'nope' },
        { id: 'a', kind: 'goals' },
        { kind: 'chart' },
        'nope',
        { kind: 'latest', source: 'view:x', count: 10, title: 'Mes jeux' },
      ]),
    ).toEqual([
      newWidget('number', 'a', { period: 'year' }),
      newWidget('latest', 'widget-4', { source: 'view:x', count: 10, title: 'Mes jeux' }),
    ]);
    expect(readWidgets({ widgets: [] })).toEqual([]);
  });

  it('starts a space with its time, its skills and its sessions; the account with each space', () => {
    expect(defaultSpaceWidgets().map((widget) => [widget.kind, widget.measure])).toEqual([
      ['number', '$duration'],
      ['skills', '$count'],
      ['latest', '$count'],
    ]);
    const global = defaultGlobalWidgets([SPACE]);
    expect(global.map((widget) => [widget.kind, widget.space_id])).toEqual([
      ['number', SPACE],
      ['monthly', null],
      ['skills', null],
      ['goals', null],
    ]);
    expect(widgetsSchema.safeParse(global).success).toBe(true);
  });
});
