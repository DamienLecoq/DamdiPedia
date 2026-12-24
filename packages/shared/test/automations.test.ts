import { describe, expect, it } from 'vitest';
import {
  automationDraftSchema,
  automationFields,
  automationValueOf,
  checkAutomation,
  isGivenAutomationId,
  runAutomations,
  shownAutomations,
  type Automation,
  type AutomationDraft,
} from '../src/automations';
import { entryTypeSchema, type EntryType } from '../src/model';

const SONG = '00000000-0000-4000-8000-000000000001';
const SKILL = '00000000-0000-4000-8000-000000000002';

function typeOf(id: string, system_kind: EntryType['system_kind'], fields: unknown[]): EntryType {
  return entryTypeSchema.parse({
    id,
    name: system_kind === 'skill' ? 'Compétence' : 'Morceau',
    icon: null,
    color: null,
    system_kind,
    fields,
    created_at: '2026-12-24T10:00:00Z',
    updated_at: '2026-12-24T10:00:00Z',
  });
}

const song = typeOf(SONG, null, [
  {
    key: 'statut',
    label: 'Statut',
    kind: 'status',
    options: [
      { value: 'a_apprendre', label: 'À apprendre' },
      { value: 'en_cours', label: 'En cours' },
      { value: 'appris', label: 'Appris' },
    ],
  },
  { key: 'joue', label: 'Je le joue', kind: 'checkbox' },
  { key: 'capo', label: 'Capo', kind: 'number' },
  { key: 'genre', label: 'Genre', kind: 'select' },
]);
const skill = typeOf(SKILL, 'skill', [
  { key: 'level', label: 'Niveau', kind: 'number', min: 0, max: 4 },
  { key: 'level_suggested', label: 'Niveau suggéré', kind: 'number' },
  { key: 'level_set_at', label: 'Niveau choisi le', kind: 'date' },
]);

function rule(change: Partial<Automation>): Automation {
  return {
    id: 'r1',
    type_id: SONG,
    trigger: 'worked_on',
    when_field: null,
    when_value: null,
    field: 'statut',
    value: 'en_cours',
    only_from: null,
    builtin: null,
    hidden: false,
    position: 1,
    ...change,
  };
}

describe('automationFields', () => {
  it('offers the fields that hold a choice: options, a checkbox, the level of a skill', () => {
    expect(automationFields(song).map((field) => [field.key, field.can_be_empty])).toEqual([
      ['statut', true],
      ['joue', false],
    ]);
    expect(automationFields(skill)).toMatchObject([
      {
        key: 'level',
        can_be_empty: false,
        choices: [{ value: 0, label: 'Pas commencé' }, {}, {}, {}, {}],
      },
    ]);
  });
});

describe('checkAutomation', () => {
  const draft: AutomationDraft = {
    type_id: SONG,
    trigger: 'field_set',
    when_field: 'statut',
    when_value: 'appris',
    field: 'joue',
    value: true,
    only_from: null,
  };

  it('takes fields of the type, and values they can hold', () => {
    expect(checkAutomation(draft, song)).toBe(true);
    expect(checkAutomation({ ...draft, when_value: 'oublié' }, song)).toBe(false);
    expect(checkAutomation({ ...draft, field: 'capo', value: 2 }, song)).toBe(false);
    expect(checkAutomation({ ...draft, only_from: [null] }, song)).toBe(false);
    expect(
      checkAutomation(
        {
          ...draft,
          field: 'statut',
          value: 'en_cours',
          when_field: 'joue',
          when_value: true,
          only_from: [null],
        },
        song,
      ),
    ).toBe(true);
    expect(checkAutomation({ ...draft, type_id: SKILL }, song)).toBe(false);
  });

  it('needs a field and its value to watch a field, and not the one it changes', () => {
    expect(automationDraftSchema.safeParse(draft).success).toBe(true);
    expect(automationDraftSchema.safeParse({ ...draft, when_value: null }).success).toBe(false);
    expect(automationDraftSchema.safeParse({ ...draft, field: 'statut', value: 'x' }).success).toBe(
      false,
    );
    expect(automationDraftSchema.safeParse({ ...draft, trigger: 'worked_on' }).success).toBe(false);
  });
});

describe('runAutomations', () => {
  it('reads a level as 0 until chosen, a checkbox as unchecked, an empty value as null', () => {
    expect(automationValueOf(skill, {}, 'level')).toBe(0);
    expect(automationValueOf(song, {}, 'joue')).toBe(false);
    expect(automationValueOf(song, { statut: '' }, 'statut')).toBeNull();
  });

  it('changes a field when worked on, only from the values given', () => {
    const started = rule({ only_from: [null, 'a_apprendre'] });
    expect(runAutomations([started], song, {}, { trigger: 'worked_on' })).toEqual({
      statut: 'en_cours',
    });
    expect(
      runAutomations([started], song, { statut: 'appris' }, { trigger: 'worked_on' }),
    ).toBeNull();
    expect(
      runAutomations([started], song, { statut: 'en_cours' }, { trigger: 'worked_on' }),
    ).toBeNull();
    // Another event, another type, a hidden rule: nothing.
    expect(runAutomations([started], skill, {}, { trigger: 'worked_on' })).toBeNull();
    expect(
      runAutomations([{ ...started, hidden: true }], song, {}, { trigger: 'worked_on' }),
    ).toBeNull();
  });

  it('follows a field only when it takes the value, each rule on what the one before left', () => {
    const learnt = rule({
      trigger: 'field_set',
      when_field: 'statut',
      when_value: 'appris',
      field: 'joue',
      value: true,
    });
    const event = { trigger: 'field_set' as const, before: { statut: 'en_cours' } };
    expect(runAutomations([learnt], song, { statut: 'appris' }, event)).toEqual({
      statut: 'appris',
      joue: true,
    });
    // Already « Appris » before: the change was another one.
    expect(
      runAutomations(
        [learnt],
        song,
        { statut: 'appris' },
        { ...event, before: { statut: 'appris' } },
      ),
    ).toBeNull();
    const back = rule({
      trigger: 'field_set',
      when_field: 'statut',
      when_value: 'appris',
      field: 'joue',
      value: false,
      only_from: [true],
    });
    expect(runAutomations([learnt, back], song, { statut: 'appris' }, event)).toEqual({
      statut: 'appris',
      joue: false,
    });
  });
});

describe('shownAutomations', () => {
  it('shows the app’s rule on the skill type until changed, then the user’s', () => {
    const own = rule({ id: 'own', position: 3 });
    const shown = shownAutomations([own], SKILL);
    expect(shown.map((one) => one.id)).toEqual(['builtin:skill_started', 'own']);
    expect(shown[0]).toMatchObject({ type_id: SKILL, field: 'level', value: 2, only_from: [0] });
    expect(isGivenAutomationId(shown[0]?.id ?? '')).toBe(true);
    expect(runAutomations(shown, skill, { level: 0 }, { trigger: 'worked_on' })).toEqual({
      level: 2,
    });

    const changed = rule({
      id: 'stored',
      type_id: SKILL,
      field: 'level',
      value: 1,
      builtin: 'skill_started',
    });
    expect(shownAutomations([own, changed], SKILL).map((one) => one.id)).toEqual(['stored', 'own']);
    expect(shownAutomations([{ ...changed, hidden: true }], SKILL)).toEqual([]);
    expect(shownAutomations([], null)).toEqual([]);
  });
});
