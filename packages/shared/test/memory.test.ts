import { describe, expect, it } from 'vitest';
import { citedRefs, memoryAskRequestSchema, memoryEventSchema } from '../src/memory';

describe('the Memory’s contract', () => {
  it('reads the citations of an answer, in order, each once', () => {
    expect(
      citedRefs('Vu [[e3]] et [[p2]], puis [[e3]], [[m1]] et [[d1]] ; pas [[x1]] ni [e4].'),
    ).toEqual(['e3', 'p2', 'm1', 'd1']);
  });

  it('checks the question and the events', () => {
    const now = '2026-12-17T10:00:00+01:00';
    expect(memoryAskRequestSchema.safeParse({ question: ' ', mode: 'base', now }).success).toBe(
      false,
    );
    expect(memoryAskRequestSchema.safeParse({ question: 'Où ?', mode: 'web', now }).success).toBe(
      false,
    );
    expect(
      memoryEventSchema.safeParse({
        type: 'source',
        source: {
          ref: 'q1',
          kind: 'entry',
          entry_id: '00000000-0000-4000-8000-000000000001',
          title: 'Katakana',
          file_id: null,
          page: null,
        },
      }).success,
    ).toBe(false);
    expect(
      memoryEventSchema.parse({ type: 'answer', text: 'Voilà [[e1]].', mode: 'base_general' }),
    ).toEqual({ type: 'answer', text: 'Voilà [[e1]].', mode: 'base_general' });
  });

  it('names a day of the calendar by its date alone (step 14)', () => {
    const source = (patch: object) =>
      memoryEventSchema.safeParse({
        type: 'source',
        source: { ref: 'd1', kind: 'day', day: '2026-12-14', ...patch },
      }).success;
    expect(source({})).toBe(true);
    expect(source({ ref: 'e1' })).toBe(false);
    expect(source({ day: 'hier' })).toBe(false);
  });
});
