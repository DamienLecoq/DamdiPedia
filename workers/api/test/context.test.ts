import { describe, expect, it } from 'vitest';
import { buildLibrarianPrompt, describeNow, type LibrarianContext } from '../src/librarian/context';
import { A1_TEXT, IDS, KANA, NOW, SKILLS, SPACES, TYPES, WONDERWALL } from './fixtures';

function context(overrides: Partial<LibrarianContext> = {}): LibrarianContext {
  return {
    rawText: A1_TEXT,
    now: NOW,
    spaces: SPACES,
    types: TYPES,
    entries: [WONDERWALL, KANA],
    skills: SKILLS,
    spaceHint: null,
    profile: '',
    ...overrides,
  };
}

describe('buildLibrarianPrompt', () => {
  it('gives short references instead of ids', () => {
    const { prompt, system, refs } = buildLibrarianPrompt(context());
    expect([...refs.spaces]).toEqual([
      ['s1', IDS.guitare],
      ['s2', IDS.japonais],
    ]);
    expect([...refs.types]).toEqual([
      ['t1', IDS.morceau],
      ['t2', IDS.lecon],
    ]);
    expect([...refs.entries]).toEqual([
      ['e1', IDS.wonderwall],
      ['e2', IDS.kana],
    ]);
    for (const id of Object.values(IDS)) expect(prompt).not.toContain(id);
    expect(system).toContain('Ne fais jamais comme si une fiche existait');
  });

  it('describes the spaces, the types with their fields, and the entries with their values', () => {
    const { prompt } = buildLibrarianPrompt(context());
    expect(prompt).toContain("Aujourd'hui : dimanche 13 décembre 2026, 18 h 42 (2026-12-13).");
    expect(prompt).toContain('- s1 : Guitare\n- s2 : Japonais (Apprendre à lire et parler)');
    expect(prompt).toContain('- t1 : Morceau (espaces : s1)');
    expect(prompt).toContain(
      '  - statut (« Statut ») : un statut parmi « À apprendre », « En cours », « Appris », du début à la fin',
    );
    expect(prompt).toContain('  - capo (« Capo ») : nombre, de 0 à 12');
    expect(prompt).toContain('  - bpm (« BPM ») : nombre en bpm');
    expect(prompt).toContain('  - vue (« Vue ») : case à cocher : oui ou non');
    expect(prompt).toContain(
      '- e1 : « Wonderwall », Morceau (t1), espaces : s1 ; statut : En cours ; accords : Em7, G, Dsus4, A7sus4',
    );
    expect(prompt).toContain('- e2 : « Les kana », Leçon (t2), espaces : s2 ; vue : oui');
    expect(prompt).toContain(`<<<\n${A1_TEXT}\n>>>`);
    expect(prompt).not.toContain('dernière fois');
  });

  it('offers the space used last time', () => {
    expect(buildLibrarianPrompt(context({ spaceHint: IDS.japonais })).prompt).toContain(
      'Espace utilisé la dernière fois : s2.',
    );
  });

  it('lists the skills with their things to know not checked yet', () => {
    const { prompt, refs } = buildLibrarianPrompt(
      context({ skills: [...SKILLS, { ...SKILLS[1]!, id: IDS.kana, title: 'Kana', items: [] }] }),
    );
    expect(prompt).toContain(
      'Compétences :\n- k1 : Changements d’accords (espaces : s1) ; à savoir : k1.1 « Em7 → G », k1.2 « C → G »',
    );
    expect(prompt).toContain('- k3 : Kana (espaces : s2) ; rien à cocher');
    expect([...refs.skills]).toEqual([
      ['k1', IDS.accords],
      ['k2', IDS.katakana],
      ['k3', IDS.kana],
    ]);
    expect(refs.items.get('k2.1')).toBe(IDS.presentation);
    expect(buildLibrarianPrompt(context({ skills: [] })).prompt).toContain(
      'Compétences :\n(aucune)',
    );
  });

  it('leaves out the fields the AI cannot fill', () => {
    const { prompt } = buildLibrarianPrompt(
      context({
        types: [
          {
            ...TYPES[0]!,
            fields: [
              { key: 'accords', label: 'Accords', kind: 'chords' },
              { key: 'statut', label: 'Statut', kind: 'text' },
            ],
          },
        ],
        entries: [{ ...WONDERWALL, fields: { accords: 'Em7', statut: 'Appris' } }],
        skills: [],
      }),
    );
    expect(prompt).not.toContain('accords');
    expect(prompt).toContain('; statut : Appris');
  });

  it('says when there is nothing to show', () => {
    const { prompt } = buildLibrarianPrompt(context({ types: [], entries: [WONDERWALL] }));
    expect(prompt).toContain('Types de fiches :\n(aucun)');
    expect(prompt).toContain('dont le texte parle peut-être :\n(aucune)');
  });

  it('restricts the space of the session to the given ones in the answer schema', () => {
    const { schema } = buildLibrarianPrompt(context());
    expect(schema).toMatchObject({
      properties: { session: { properties: { space: { type: 'string', enum: ['s1', 's2'] } } } },
    });
    // The schema kept for the next calls is not changed.
    const other = buildLibrarianPrompt(context({ spaces: [SPACES[0]!] })).schema;
    expect(other).toMatchObject({
      properties: { session: { properties: { space: { enum: ['s1'] } } } },
    });
  });
});

describe('the AI profile and new fields', () => {
  it('puts the profile first, as data', () => {
    const { prompt } = buildLibrarianPrompt(context({ profile: 'Guitare depuis deux ans.' }));
    expect(prompt.startsWith('Ce que la personne dit d')).toBe(true);
    expect(prompt).toContain('<<<\nGuitare depuis deux ans.\n>>>');
    expect(buildLibrarianPrompt(context()).prompt).not.toContain('Ce que la personne dit');
  });

  it('restricts the kinds of new fields to those the app knows', () => {
    const { schema } = buildLibrarianPrompt(context());
    expect(schema).toMatchObject({
      properties: {
        new_fields: {
          items: {
            properties: { kind: { enum: expect.arrayContaining(['number', 'status']) as unknown } },
          },
        },
      },
    });
  });
});

describe('describeNow', () => {
  it('reads the local date and time as the user wrote them', () => {
    expect(describeNow('2026-12-01T09:05:00+01:00')).toBe('mardi 1er décembre 2026, 9 h 05');
    expect(describeNow('2026-12-13T23:30:00-08:00')).toBe('dimanche 13 décembre 2026, 23 h 30');
  });
});
