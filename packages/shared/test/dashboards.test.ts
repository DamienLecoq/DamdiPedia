import { describe, expect, it } from 'vitest';
import {
  defaultGlobalWidgets,
  defaultSpaceWidgets,
  leadWidget,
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
    const global = defaultGlobalWidgets([{ id: SPACE, widgets: null }]);
    expect(global.map((widget) => [widget.kind, widget.space_id, widget.measure])).toEqual([
      ['number', SPACE, '$duration'],
      ['monthly', null, '$duration'],
      ['skills', null, '$count'],
      ['goals', null, '$count'],
    ]);
    expect(widgetsSchema.safeParse(global).success).toBe(true);
  });

  it("stands a space on the account's dashboard by the lead of its own", () => {
    const games = [
      newWidget('skills', 'a'),
      newWidget('latest', 'b', { source: 'type-game', title: 'Mes jeux' }),
      newWidget('number', 'c', { source: 'type-game' }),
    ];
    expect(leadWidget(SPACE, games)).toEqual({
      ...games[1],
      id: `space-${SPACE}`,
      space_id: SPACE,
    });
    // Only skills or goals, or nothing at all: the time spent this month.
    for (const widgets of [[newWidget('goals', 'g')], []]) {
      expect(leadWidget(SPACE, widgets)).toMatchObject({ kind: 'number', measure: '$duration' });
    }
    const global = defaultGlobalWidgets([{ id: SPACE, widgets: games }]);
    expect(global.map((widget) => [widget.kind, widget.space_id])).toEqual([
      ['latest', SPACE],
      ['monthly', null],
      ['skills', null],
      ['goals', null],
    ]);
    expect(widgetsSchema.safeParse(global).success).toBe(true);
  });
});
