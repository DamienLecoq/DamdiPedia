import { aiProposalSchema, type FieldDef } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { formatFieldValue, lineDetail } from '../src/capture/proposal-lines';

const ZELDA = '00000000-0000-4000-8000-0000000000c8';
const MARIO = '00000000-0000-4000-8000-0000000000c9';
const SERIES: FieldDef = { key: 'serie', label: 'Série', kind: 'entry_ref' };

function proposal(op: 'create_entry' | 'update_entry', titles?: Record<string, string>) {
  return aiProposalSchema.parse({
    id: '00000000-0000-4000-8000-000000000001',
    capture_id: null,
    op,
    target_entry_id: null,
    payload: { fields: { serie: ZELDA } },
    preview: {
      title: 'Tears of the Kingdom',
      type_name: 'Jeu',
      fields: [SERIES],
      before: op === 'update_entry' ? { serie: MARIO } : {},
      note: null,
      ...(titles ? { titles } : {}),
    },
    reason: '',
    quote: null,
    position: 0,
    status: 'pending',
    result: null,
  });
}

describe('links to an entry in a proposal (step 2, lot 5)', () => {
  it('shows the title of the entry linked to, when the proposal gives it', () => {
    const titles = { [ZELDA]: 'The Legend of Zelda', [MARIO]: 'Super Mario' };
    expect(lineDetail(proposal('create_entry', titles), undefined)).toBe(
      'Jeu · Série : The Legend of Zelda',
    );
    expect(lineDetail(proposal('update_entry', titles), undefined)).toBe(
      'Série : Super Mario → The Legend of Zelda',
    );
  });

  it('says only that an entry is linked when its title is unknown', () => {
    expect(formatFieldValue(SERIES, ZELDA)).toBe('Une fiche liée');
    expect(lineDetail(proposal('create_entry'), undefined)).toBe('Jeu · Série : Une fiche liée');
  });
});
