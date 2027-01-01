import {
  emptyDays,
  type DaysData,
  type EntryAiResponse,
  type FieldDef,
  type LibrarianAnswer,
  type MeaningHit,
  type ProposalInput,
  type SetupProposalAnswer,
  type SessionInput,
  type SetupQuestionsAnswer,
} from '@damdipedia/shared';
import { vi } from 'vitest';
import type { RepoFile, RepoReader } from '../src/github/repos';
import type {
  CaptureAttachments,
  AiUsageRecord,
  AppliedProposal,
  ContextEntry,
  ContextSkill,
  StoredGithubAccount,
  EntryPrint,
  EntryToEmbed,
  StoredRepo,
  SourceLesson,
  SourcePage,
  StoredSegment,
  StoredTranscript,
  StoredItemResource,
  StoredPage,
  PastExercise,
  StoredTraining,
  TrainingPhoto,
  TrainingToCorrect,
  StoredSkillItem,
  SearchHit,
  SessionRow,
  SkillTree,
  EntryProposalsKind,
  ContextSpace,
  ContextType,
  EntryRow,
  FileWithAiInput,
  LibrarianStore,
  StoredCapture,
  StoredEntry,
  StoredGoal,
  StoredLink,
  SessionType,
} from '../src/librarian/store';

/** The reference capture of the spec (annex A1) and the base it is told against. */

export const A1_TEXT =
  'Séance de 45 min. J’ai enfin Wonderwall en entier : capo 2, grattage ↓ ↓↑ ↑↓↑ à 87 bpm. ' +
  'Je bloque encore sur le passage Em7 → G. Un pote m’a conseillé Hotel California.';

export const IDS = {
  capture: '00000000-0000-4000-8000-000000000001',
  guitare: '00000000-0000-4000-8000-0000000000a1',
  japonais: '00000000-0000-4000-8000-0000000000a2',
  morceau: '00000000-0000-4000-8000-0000000000b1',
  lecon: '00000000-0000-4000-8000-0000000000b2',
  wonderwall: '00000000-0000-4000-8000-0000000000c1',
  kana: '00000000-0000-4000-8000-0000000000c2',
  session: '00000000-0000-4000-8000-0000000000d1',
  accords: '00000000-0000-4000-8000-0000000000f1',
  katakana: '00000000-0000-4000-8000-0000000000f2',
  em7: '00000000-0000-4000-8000-0000000000f3',
  cg: '00000000-0000-4000-8000-0000000000f4',
  presentation: '00000000-0000-4000-8000-0000000000f5',
  katakanisation: '00000000-0000-4000-8000-0000000000f6',
} as const;

export const MORCEAU_FIELDS: FieldDef[] = [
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
  { key: 'capo', label: 'Capo', kind: 'number', min: 0, max: 12 },
  { key: 'bpm', label: 'BPM', kind: 'number', unit: 'bpm' },
  { key: 'grattage', label: 'Grattage', kind: 'text' },
  { key: 'accords', label: 'Accords', kind: 'text' },
];

export const SPACES: ContextSpace[] = [
  { id: IDS.guitare, name: 'Guitare', description: null },
  {
    id: IDS.japonais,
    name: 'Japonais',
    description: 'Apprendre à lire et parler',
    notebook_url: 'https://notebooklm.google.com/notebook/japonais',
  },
];

export const TYPES: ContextType[] = [
  { id: IDS.morceau, name: 'Morceau', fields: MORCEAU_FIELDS, space_ids: [IDS.guitare] },
  {
    id: IDS.lecon,
    name: 'Leçon',
    fields: [{ key: 'vue', label: 'Vue', kind: 'checkbox' }],
    space_ids: [IDS.japonais],
  },
];

/** The system type of skills (spec 10.2). */
export const SKILL_TYPE: ContextType = {
  id: '00000000-0000-4000-8000-0000000000e8',
  name: 'Compétence',
  fields: [],
  space_ids: [],
  system_kind: 'skill',
};

/** The system type of sessions. */
export const SESSION_TYPE: ContextType = {
  id: '00000000-0000-4000-8000-0000000000e9',
  name: 'Séance',
  fields: [],
  space_ids: [],
  system_kind: 'session',
};

/** The default session type, as the Librarian reads it (plan, line 54). */
export const DEFAULT_SESSION_TYPE: SessionType = {
  id: SESSION_TYPE.id,
  name: 'Séance',
  app: null,
  fields: [
    { key: 'date', label: 'Date', kind: 'date', required: true },
    { key: 'duration_min', label: 'Durée', kind: 'number', unit: 'min', min: 0 },
    { key: 'difficulties', label: 'Difficultés', kind: 'long_text' },
  ],
  template: null,
};

/**
 * A text shared by a training app (plan, line 54), made up: the shape such an app gives (its title,
 * its day and start, each exercise with its sets, its signature and the link of the session).
 */
export const APP_TEXT = [
  'Séance du soir 🏋️',
  'Le dimanche 13 déc. 2026 à 17:50',
  '',
  'Développé couché (Barre)',
  'Série 1: 60 kg x 10',
  'Série 2: 70 kg x 8',
  '',
  'Gainage',
  'Série 1: 45 s',
  '',
  '@hevyapp',
  'https://hevy.com/workout/AbCdEf12345',
].join('\n');

/** The session type of that app, once validated: its own fields and the table of its detail. */
export const HEVY_TYPE: SessionType = {
  id: '00000000-0000-4000-8000-0000000000ea',
  name: 'Séance Hevy',
  app: 'Hevy',
  fields: [
    ...DEFAULT_SESSION_TYPE.fields,
    { key: 'volume', label: 'Volume', kind: 'number', unit: 'kg' },
    { key: 'lien', label: 'Lien', kind: 'url' },
  ],
  template: {
    type: 'doc',
    content: [
      {
        type: 'configBlock',
        attrs: {
          kind: 'table',
          config: {
            title: 'Exercices',
            columns: [
              { id: 'exercice', label: 'Exercice', kind: 'text', unit: null },
              { id: 'charge', label: 'Charge max', kind: 'number', unit: 'kg' },
            ],
          },
          data: { rows: [] },
        },
      },
      { type: 'paragraph' },
    ],
  },
};

type AppAnswer = NonNullable<LibrarianAnswer['app']>;

/** What a good answer to APP_TEXT looks like, the first time the app is seen. */
export function appAnswer(app: Partial<AppAnswer> = {}): LibrarianAnswer {
  return {
    session: {
      space: 's1',
      date: '2026-12-13',
      duration_min: null,
      summary: 'Séance de poussée : développé couché et gainage.',
      mentions: [],
      difficulties: [],
    },
    operations: [],
    new_fields: [],
    evidence: [],
    checks: [],
    app: {
      name: 'Hevy',
      title: 'Séance du soir 🏋️',
      start_time: '17:50',
      fields: [],
      new_type: {
        fields: [
          { label: 'Volume', kind: 'number', unit: 'kg', value: '1 160' },
          { label: 'Records', kind: 'number', unit: null, value: '1' },
          { label: 'Lien', kind: 'url', unit: null, value: 'https://hevy.com/workout/AbCdEf12345' },
          { label: 'Durée', kind: 'duration', unit: null, value: '52' },
          { label: 'Humeur', kind: 'rating20', unit: null, value: '15' },
        ],
        table_title: 'Exercices',
        columns: [
          { label: 'Exercice', kind: 'text', unit: null },
          { label: 'Séries', kind: 'number', unit: null },
          { label: 'Charge max', kind: 'number', unit: 'kg' },
          { label: 'Répétitions', kind: 'text', unit: null },
        ],
      },
      rows: [
        ['Développé couché (Barre)', '2', '70 kg', '10, 8'],
        ['Gainage', '1', '', '45 s'],
        ['', '', '', ''],
      ],
      ...app,
    },
  };
}

export const WONDERWALL: ContextEntry = {
  id: IDS.wonderwall,
  type_id: IDS.morceau,
  title: 'Wonderwall',
  fields: { statut: 'en_cours', accords: 'Em7, G, Dsus4, A7sus4' },
  updated_at: '2026-12-10T10:00:00Z',
  space_ids: [IDS.guitare],
};

export const KANA: ContextEntry = {
  id: IDS.kana,
  type_id: IDS.lecon,
  title: 'Les kana',
  fields: { vue: true },
  updated_at: '2026-12-09T10:00:00Z',
  space_ids: [IDS.japonais],
};

/** The skills the Librarian reads (spec 8.5): their things to know not checked yet. */
export const SKILLS: ContextSkill[] = [
  {
    id: IDS.accords,
    title: 'Changements d’accords',
    space_ids: [IDS.guitare],
    items: [
      { id: IDS.em7, label: 'Em7 → G' },
      { id: IDS.cg, label: 'C → G' },
    ],
  },
  {
    id: IDS.katakana,
    title: 'Katakana',
    space_ids: [IDS.japonais],
    items: [
      { id: IDS.presentation, label: 'présentation' },
      { id: IDS.katakanisation, label: 'règles de katakanisation' },
    ],
  },
];

export const NOW = '2026-12-13T18:42:00+01:00';

/** What a good answer to A1 looks like, with the references of `buildLibrarianPrompt`. */
export function a1Answer(overrides: Partial<LibrarianAnswer> = {}): LibrarianAnswer {
  return {
    session: {
      space: 's1',
      date: '2026-12-13',
      duration_min: 45,
      summary:
        'Séance de 45 minutes.\nJ’ai enfin Wonderwall en entier : capo 2, grattage ↓ ↓↑ ↑↓↑ à 87 bpm.\n' +
        'Je bloque encore sur le passage Em7 → G.\nUn ami m’a conseillé Hotel California.',
      mentions: ['e1', 'n1'],
      difficulties: [],
    },
    operations: [
      {
        op: 'update_entry',
        entry: 'e1',
        new_ref: null,
        type: null,
        title: null,
        fields: [
          { key: 'statut', value: 'Appris' },
          { key: 'capo', value: '2' },
          { key: 'grattage', value: '↓ ↓↑ ↑↓↑' },
          { key: 'bpm', value: '87' },
        ],
        note: null,
        reason: 'Morceau joué en entier',
        quote: 'J’ai enfin Wonderwall en entier',
      },
      {
        op: 'create_entry',
        entry: null,
        new_ref: 'n1',
        type: 't1',
        title: 'Hotel California',
        fields: [{ key: 'statut', value: 'À apprendre' }],
        note: 'Conseillé par un ami.',
        reason: 'Morceau conseillé',
        quote: 'Un pote m’a conseillé Hotel California',
      },
    ],
    new_fields: [],
    evidence: [],
    checks: [],
    ...overrides,
  };
}

/** Questions the AI could ask for a new space "Guitare" (spec 6.2). */
export function setupQuestionsAnswer(): SetupQuestionsAnswer {
  return {
    questions: [
      {
        question: 'Que veux-tu suivre dans cet espace ?',
        examples: ['Des morceaux', 'Des exercices de technique', 'De la théorie'],
      },
      {
        question: 'Quelles informations veux-tu garder pour chaque exercice ?',
        examples: ['Le tempo', 'Une vidéo', 'Mon niveau'],
      },
      {
        question: 'Comment notes-tu où tu en es ?',
        examples: ['Un statut', 'Une note sur 20'],
      },
    ],
  };
}

export function writtenView(
  name: string,
  type: string,
  more: Partial<SetupProposalAnswer['views'][number]> = {},
): SetupProposalAnswer['views'][number] {
  return {
    name,
    type,
    layout: 'table',
    sort_field: null,
    sort_dir: null,
    group_by: null,
    filters: [],
    hidden: [],
    cover: null,
    date_field: null,
    reason: '',
    ...more,
  };
}

export function writtenField(
  label: string,
  kind: string,
  more: Partial<SetupProposalAnswer['types'][number]['fields'][number]> = {},
): SetupProposalAnswer['types'][number]['fields'][number] {
  return {
    label,
    kind,
    options: [],
    unit: null,
    min: null,
    max: null,
    target: null,
    web: false,
    ...more,
  };
}

/**
 * What the AI could propose for a new space "Guitare", with the references of
 * `buildProposalPrompt`: a new type, and the user's type Morceau (t1) used there too.
 */
export function setupProposalAnswer(
  overrides: Partial<SetupProposalAnswer> = {},
): SetupProposalAnswer {
  return {
    types: [
      {
        name: 'Exercice',
        icon: 'dumbbell',
        blocks: [],
        fields: [
          writtenField('Statut', 'status', { options: ['À travailler', 'En cours', 'Acquis'] }),
          writtenField('Tempo', 'number', { unit: 'bpm', min: 40, max: 240 }),
          writtenField('Vidéo', 'youtube'),
        ],
        reason: 'Tu travailles des exercices de technique.',
      },
    ],
    reuse: [{ type: 't1', reason: 'Tes morceaux ont déjà leur type.' }],
    views: [],
    skills: [],
    training_formats: [],
    widgets: [],
    actions: [],
    automations: [],
    ...overrides,
  };
}

function toRow({ space_ids: _spaces, ...row }: ContextEntry): EntryRow {
  return row;
}

/**
 * Some days of December 2026, as read_days gives them (step 14): a song learnt on the 12th, a skill
 * that went up and a lesson added on the 14th, a mark alone on the 20th.
 */
export const DECEMBER_DAYS: Partial<DaysData> = {
  sessions: [
    {
      id: IDS.session,
      day: '2026-12-12',
      title: '',
      duration_min: 45,
      space_ids: [IDS.guitare],
      text: 'Wonderwall en entier.',
      picture_id: null,
      created_at: '2026-12-12T20:00:00Z',
    },
    {
      id: '00000000-0000-4000-8000-0000000000d2',
      day: '2026-12-14',
      title: 'Les katakana',
      duration_min: null,
      space_ids: [IDS.japonais],
      text: 'Lu un menu.',
      picture_id: null,
      created_at: '2026-12-14T18:00:00Z',
    },
  ],
  items: [
    {
      id: IDS.katakanisation,
      day: '2026-12-14',
      entry_id: IDS.katakana,
      label: 'règles de katakanisation',
    },
  ],
  changes: [
    {
      day: '2026-12-12',
      entry_id: IDS.wonderwall,
      field: 'statut',
      before: 'en_cours',
      after: 'appris',
      now: 'appris',
    },
    {
      day: '2026-12-12',
      entry_id: IDS.wonderwall,
      field: 'bpm',
      before: 80,
      after: 87,
      now: 87,
    },
    {
      day: '2026-12-14',
      entry_id: IDS.katakana,
      field: 'level',
      before: 1,
      after: 2,
      now: 2,
    },
  ],
  worked: [
    {
      day: '2026-12-14',
      entry_id: IDS.katakana,
      session_id: '00000000-0000-4000-8000-0000000000d2',
      note: 'Lent sur シ et ツ.',
    },
  ],
  added: [{ day: '2026-12-14', entry_id: IDS.kana }],
  entries: [
    { id: IDS.wonderwall, title: 'Wonderwall', type_id: IDS.morceau, space_ids: [IDS.guitare] },
    { id: IDS.katakana, title: 'Katakana', type_id: SKILL_TYPE.id, space_ids: [IDS.japonais] },
    { id: IDS.kana, title: 'Leçon 3', type_id: IDS.lecon, space_ids: [IDS.japonais] },
  ],
  notes: [
    { day: '2026-12-12', rating: 5, note: 'Enfin\nen entier !' },
    { day: '2026-12-20', rating: 2, note: '' },
  ],
};

/**
 * Some goals, as list_goals gives them (step 15): two of 2027, one in no space, and three of before,
 * one for a day, one given up and one of no year.
 */
export const GOALS: StoredGoal[] = [
  {
    id: '00000000-0000-4000-8000-000000000301',
    title: 'Jouer un morceau en entier',
    space_ids: [IDS.guitare],
    status: 'reached',
    year: null,
    target_date: null,
  },
  {
    id: '00000000-0000-4000-8000-000000000302',
    title: 'Passer le JLPT N5',
    space_ids: [IDS.japonais],
    status: 'open',
    year: null,
    target_date: '2026-12-06',
  },
  {
    id: '00000000-0000-4000-8000-000000000303',
    title: 'Lire six livres',
    space_ids: [],
    status: 'abandoned',
    year: 2026,
    target_date: null,
  },
  {
    id: '00000000-0000-4000-8000-000000000304',
    title: 'Lire un menu au restaurant',
    space_ids: [IDS.japonais],
    status: 'open',
    year: 2027,
    target_date: null,
  },
  {
    id: '00000000-0000-4000-8000-000000000305',
    title: 'Passer le permis',
    space_ids: [],
    status: 'open',
    year: 2027,
    target_date: null,
  },
];

export interface FakeStoreOptions {
  /** Entries whose meaning print is to be made (step 11), and the entries close in meaning. */
  toEmbed?: EntryToEmbed[];
  meaning?: MeaningHit[];
  capture?: StoredCapture | null;
  /** The photos and files joined to the capture (step 12). */
  attachments?: CaptureAttachments;
  spaces?: ContextSpace[];
  types?: ContextType[];
  entries?: ContextEntry[];
  /** Entries the search on the capture finds; the others are only found by their title. */
  searchable?: string[];
  profile?: string;
  /** The entry Étoffer or the rewrite reads. */
  entry?: StoredEntry | null;
  links?: StoredLink[];
  refusedFields?: Array<{ type_id: string; label: string }>;
  /** The session types: the default one, and those of the apps (plan, line 54). */
  sessionTypes?: SessionType[];
  refusedApps?: string[];
  skills?: ContextSkill[];
  /** The things to know of a skill, by its id. */
  skillItems?: Record<string, StoredSkillItem[]>;
  /** What the search of the Memory can find: a hit is found by any word of its title or excerpt. */
  hits?: SearchHit[];
  sessions?: SessionRow[];
  /** What read_days gives, whatever the period. */
  days?: Partial<DaysData>;
  tree?: SkillTree;
  goals?: StoredGoal[];
  /** More entries getEntry reads, beside `entry`. */
  stored?: StoredEntry[];
  /** Things to know by their id, with their skill. */
  items?: Array<StoredSkillItem & { skill_id: string }>;
  repos?: StoredRepo[];
  /** The user's GitHub account (step 10). */
  github?: StoredGithubAccount;
  /** The lessons of a playlist, by its Source. */
  lessons?: Record<string, SourceLesson[]>;
  /** The pages of the files, by entry. */
  pages?: Record<string, SourcePage[]>;
  /** The transcripts of an entry, each with its segments. */
  transcripts?: Record<string, Array<StoredTranscript & { segments: StoredSegment[] }>>;
  /** The resources of the things to know. */
  resources?: StoredItemResource[];
  /** The pages of files read for the resources. */
  filePages?: StoredPage[];
  /** The exercises done before, by target. */
  past?: Record<string, PastExercise[]>;
  trainings?: StoredTraining[];
  /** The training the correction reads. */
  training?: TrainingToCorrect | null;
  /** The photos joined to it, by file id. */
  photos?: Record<string, TrainingPhoto>;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2);
}

/** An in-memory store: search by words of the title, `fileWithAi` recorded. */
function transcriptOf(transcript: StoredTranscript): StoredTranscript {
  const { id, entry_id, name, duration_s, status, done_s, language } = transcript;
  return { id, entry_id, name, duration_s, status, done_s, language };
}

export function fakeStore(options: FakeStoreOptions = {}) {
  const entries = options.entries ?? [WONDERWALL, KANA];
  const searchable = new Set(options.searchable ?? entries.map((entry) => entry.id));
  const store = {
    getCapture: vi.fn((id: string) =>
      Promise.resolve(
        options.capture === undefined
          ? id === IDS.capture
            ? { id, raw_text: A1_TEXT, status: 'new' }
            : null
          : options.capture,
      ),
    ),
    captureAttachments: vi.fn((_captureId: string, _photoLimit: number) =>
      Promise.resolve(options.attachments ?? { photos: [], others: [] }),
    ),
    listSpaces: vi.fn(() => Promise.resolve(options.spaces ?? SPACES)),
    listTypes: vi.fn(() => Promise.resolve(options.types ?? TYPES)),
    allTypes: vi.fn(() => Promise.resolve([...(options.types ?? TYPES), SKILL_TYPE, SESSION_TYPE])),
    searchEntries: vi.fn((query: string, { any }: { limit: number; any: boolean }) => {
      const words = query.toLowerCase().split(/\W+/u);
      return Promise.resolve(
        entries
          .filter((entry) => {
            const title = entry.title.toLowerCase();
            return any
              ? searchable.has(entry.id) &&
                  words.some((word) => word.length >= 3 && title.includes(word))
              : title === query.trim().toLowerCase();
          })
          .map(toRow),
      );
    }),
    recentEntries: vi.fn((_limit: number) => Promise.resolve<EntryRow[]>([])),
    entriesOfTypes: vi.fn((typeIds: string[], limit: number) =>
      Promise.resolve(
        entries
          .filter((entry) => typeIds.includes(entry.type_id))
          .slice(0, limit)
          .map(toRow),
      ),
    ),
    entrySpaces: vi.fn((ids: string[]) =>
      Promise.resolve(
        new Map(
          entries
            .filter((entry) => ids.includes(entry.id))
            .map((entry) => [entry.id, entry.space_ids]),
        ),
      ),
    ),
    listSkills: vi.fn((limit: number, _items: number) =>
      Promise.resolve((options.skills ?? SKILLS).slice(0, limit)),
    ),
    skillItems: vi.fn((skillId: string) => Promise.resolve(options.skillItems?.[skillId] ?? [])),
    searchAll: vi.fn(
      (
        query: string,
        { spaceId, limit }: { spaceId: string | null; typeId: string | null; limit: number },
      ) => {
        const wanted = words(query);
        return Promise.resolve(
          (options.hits ?? [])
            .filter((hit) => !spaceId || hit.space_ids.includes(spaceId))
            .filter((hit) => {
              const found = words(`${hit.title} ${hit.excerpt}`);
              return wanted.some((word) => found.some((other) => other.startsWith(word)));
            })
            .slice(0, limit),
        );
      },
    ),
    listSessions: vi.fn(({ spaceId, limit }: { spaceId: string | null; limit: number }) =>
      Promise.resolve(
        (options.sessions ?? [])
          .filter((session) => !spaceId || session.space_ids.includes(spaceId))
          .slice(0, limit),
      ),
    ),
    readDays: vi.fn((_from: string, _to: string, _options: { texts: boolean }) =>
      Promise.resolve({ ...emptyDays(), ...options.days }),
    ),
    skillTree: vi.fn((spaceId: string | null) => {
      const tree = options.tree ?? { skills: [], links: [] };
      return Promise.resolve({
        ...tree,
        skills: tree.skills.filter((skill) => !spaceId || skill.space_ids.includes(spaceId)),
      });
    }),
    listGoals: vi.fn((spaceId: string | null) =>
      Promise.resolve(
        (options.goals ?? []).filter((goal) => !spaceId || goal.space_ids.includes(spaceId)),
      ),
    ),
    fileWithAi: vi.fn((input: FileWithAiInput) =>
      Promise.resolve({ sessionId: IDS.session, pending: input.proposals.length }),
    ),
    logUsage: vi.fn((_record: AiUsageRecord) => Promise.resolve()),
    getProfile: vi.fn(() => Promise.resolve(options.profile ?? '')),
    refusedFields: vi.fn(() => Promise.resolve(options.refusedFields ?? [])),
    sessionTypes: vi.fn(() => Promise.resolve(options.sessionTypes ?? [DEFAULT_SESSION_TYPE])),
    refusedApps: vi.fn(() => Promise.resolve(options.refusedApps ?? [])),
    getEntry: vi.fn((id: string) =>
      Promise.resolve(
        options.entry && options.entry.id === id
          ? options.entry
          : (options.stored?.find((entry) => entry.id === id) ?? null),
      ),
    ),
    entryLinks: vi.fn((_id: string) => Promise.resolve(options.links ?? [])),
    storeEntryProposals: vi.fn(
      (_entryId: string, _kind: EntryProposalsKind, proposals: ProposalInput[]) =>
        Promise.resolve<EntryAiResponse>({
          ids: proposals.map((proposal) => proposal.id),
          applied: 0,
          pending: proposals.length,
        }),
    ),
    getSkillItem: vi.fn((id: string) =>
      Promise.resolve(options.items?.find((item) => item.id === id) ?? null),
    ),
    logSession: vi.fn((_input: { rawText: string; session: SessionInput }) =>
      Promise.resolve({ sessionId: IDS.session, captureId: IDS.capture }),
    ),
    storeMcpProposals: vi.fn((proposals: ProposalInput[], _sessionId: string | null) =>
      Promise.resolve(proposals.map((proposal) => proposal.id)),
    ),
    listRepos: vi.fn(() => Promise.resolve(options.repos ?? [])),
    entriesToEmbed: vi.fn((_model: string, limit: number) =>
      Promise.resolve((options.toEmbed ?? []).slice(0, limit)),
    ),
    saveEmbeddings: vi.fn((_model: string, _prints: EntryPrint[]) => Promise.resolve()),
    searchMeaning: vi.fn(
      (
        _vector: number[],
        _model: string,
        _options: { spaceId: string | null; typeId: string | null; limit: number },
      ) => Promise.resolve(options.meaning ?? []),
    ),
    getGithubAccount: vi.fn(() => Promise.resolve(options.github ?? null)),
    saveGithubAccount: vi.fn((_account: StoredGithubAccount) => Promise.resolve()),
    sourceLessons: vi.fn((id: string) => Promise.resolve(options.lessons?.[id] ?? [])),
    entryPages: vi.fn((id: string, limit: number) =>
      Promise.resolve((options.pages?.[id] ?? []).slice(0, limit)),
    ),
    entryTranscripts: vi.fn((id: string) =>
      Promise.resolve((options.transcripts?.[id] ?? []).map(transcriptOf)),
    ),
    getTranscript: vi.fn((id: string) => {
      const found = Object.values(options.transcripts ?? {})
        .flat()
        .find((transcript) => transcript.id === id);
      return Promise.resolve(found ? transcriptOf(found) : null);
    }),
    transcriptSegments: vi.fn((id: string, limit: number) =>
      Promise.resolve(
        Object.values(options.transcripts ?? {})
          .flat()
          .find((transcript) => transcript.id === id)
          ?.segments.slice(0, limit) ?? [],
      ),
    ),
    entriesTranscripts: vi.fn((ids: string[], limit: number) => {
      let left = limit;
      return Promise.resolve(
        ids.flatMap((id) =>
          (options.transcripts?.[id] ?? [])
            .filter((transcript) => transcript.done_s > 0)
            .map((transcript) => {
              const segments = transcript.segments.slice(0, Math.max(left, 0));
              left -= segments.length;
              return { transcript: transcriptOf(transcript), segments };
            }),
        ),
      );
    }),
    itemResources: vi.fn((ids: string[]) =>
      Promise.resolve(
        (options.resources ?? []).filter((resource) => ids.includes(resource.item_id)),
      ),
    ),
    entryItems: vi.fn((entryId: string) => {
      const itemIds = new Set(
        (options.resources ?? [])
          .filter((resource) => resource.entry_id === entryId)
          .map((resource) => resource.item_id),
      );
      return Promise.resolve((options.items ?? []).filter((item) => itemIds.has(item.id)));
    }),
    filePages: vi.fn((refs: ReadonlyArray<{ file_id: string; page: number }>) =>
      Promise.resolve(
        (options.filePages ?? []).filter((page) =>
          refs.some((ref) => ref.file_id === page.file_id && ref.page === page.page),
        ),
      ),
    ),
    pastExercises: vi.fn((ids: string[], limit: number) =>
      Promise.resolve(ids.flatMap((id) => options.past?.[id] ?? []).slice(0, limit)),
    ),
    listTrainings: vi.fn(
      ({
        spaceId,
        targetId,
        limit,
      }: {
        spaceId: string | null;
        targetId: string | null;
        limit: number;
      }) =>
        Promise.resolve(
          (options.trainings ?? [])
            .filter((training) => !spaceId || training.space_ids.includes(spaceId))
            .filter(
              (training) => !targetId || training.targets.some((target) => target.id === targetId),
            )
            .slice(0, limit),
        ),
    ),
    entryFilePages: vi.fn(
      (
        entryId: string,
        fileId: string,
        { from, to, limit }: { from: number | null; to: number | null; limit: number },
      ) => {
        const pages = (options.pages?.[entryId] ?? []).filter((page) => page.file_id === fileId);
        if (pages.length === 0) return Promise.resolve(null);
        return Promise.resolve({
          name: pages[0]?.file_name ?? '',
          pages: pages
            .filter(
              (page) => (from === null || page.page >= from) && (to === null || page.page <= to),
            )
            .slice(0, limit)
            .map(({ file_id, page, text }) => ({ file_id, page, text })),
        });
      },
    ),
    trainingToCorrect: vi.fn((id: string) =>
      Promise.resolve(options.training?.id === id ? options.training : null),
    ),
    trainingPhoto: vi.fn((trainingId: string, fileId: string) =>
      Promise.resolve(
        options.training?.id === trainingId ? (options.photos?.[fileId] ?? null) : null,
      ),
    ),
    applyMcpProposals: vi.fn((ids: string[]) =>
      Promise.resolve(
        ids.map((id): AppliedProposal => ({
          id,
          op: 'update_entry',
          status: 'applied',
          result: {},
        })),
      ),
    ),
  } satisfies LibrarianStore;
  return store;
}

/** Ids in the order they are asked for: p1, p2… as valid UUIDs. */
export function sequentialIds(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`;
  };
}

/** Wonderwall as Étoffer reads it: notes that give the capo, an empty BPM, one session. */
export const WONDERWALL_ENTRY: StoredEntry = {
  id: IDS.wonderwall,
  type_id: IDS.morceau,
  title: 'Wonderwall',
  fields: { statut: 'en_cours', accords: 'Em7, G, Dsus4, A7sus4' },
  content: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'jouer avec capo 2 sinon ca sonne faux' }],
      },
    ],
  },
  content_text: 'jouer avec capo 2 sinon ca sonne faux',
  deleted_at: null,
  type_name: 'Morceau',
  system_kind: null,
  type_fields: MORCEAU_FIELDS,
  space_ids: [IDS.guitare],
};

/** A session that talks about Wonderwall. */
export const WONDERWALL_SESSION: StoredLink = {
  entry_id: IDS.session,
  kind: 'mentions',
  outgoing: false,
  title: '',
  type_id: '00000000-0000-4000-8000-0000000000e9',
  fields: { date: '2026-12-12' },
  excerpt: 'Wonderwall en entier à 87 bpm.',
};

/** The skill « Changements d'accords » of the guitar space, as the Coach reads it (step 3 lot 5). */
export const CHORDS_ENTRY: StoredEntry = {
  id: IDS.accords,
  type_id: '00000000-0000-4000-8000-0000000000e8',
  title: 'Changements d’accords',
  fields: { level: 1 },
  content: null,
  content_text: '',
  deleted_at: null,
  type_name: 'Compétence',
  system_kind: 'skill',
  type_fields: [],
  space_ids: [IDS.guitare],
};

export const CHORDS_ITEMS: StoredSkillItem[] = [
  { id: IDS.cg, label: 'C → G', done: true },
  { id: IDS.em7, label: 'Em7 → G', done: false },
];

/** The session that proves it, with what blocked. */
export const CHORDS_SESSION: StoredLink = {
  entry_id: IDS.session,
  kind: 'evidence_for',
  outgoing: false,
  title: '',
  type_id: '00000000-0000-4000-8000-0000000000e9',
  fields: { date: '2026-12-12', difficulties: 'le passage Em7 → G' },
  excerpt: 'Séance de 45 min. Je bloque encore sur le passage Em7 → G.',
};

/** The skill « Katakana » of the Japanese space, as the Memory reads it (step 4 lot 1). */
export const KATAKANA_ENTRY: StoredEntry = {
  id: IDS.katakana,
  type_id: '00000000-0000-4000-8000-0000000000e8',
  title: 'Katakana',
  fields: { level: 2 },
  content: null,
  content_text: 'Les katakana servent aux mots étrangers.',
  deleted_at: null,
  type_name: 'Compétence',
  system_kind: 'skill',
  type_fields: [],
  space_ids: [IDS.japonais],
};

export const KATAKANA_ITEMS: StoredSkillItem[] = [
  { id: IDS.presentation, label: 'présentation', done: true },
  { id: IDS.katakanisation, label: 'règles de katakanisation', done: false },
];

/** What the search of the palette finds for « katakana ». */
export const KATAKANA_HIT: SearchHit = {
  entry_id: IDS.katakana,
  type_id: '00000000-0000-4000-8000-0000000000e8',
  title: 'Katakana',
  fields: { level: 2 },
  space_ids: [IDS.japonais],
  excerpt: 'Les \uE000katakana\uE001 servent aux mots étrangers.',
  file_id: null,
  file_name: null,
  page: null,
};

/** GitHub's raw files, played by the test: every path gives its own name as text. */
export function fakeRepos(): RepoReader & { fetchFile: ReturnType<typeof vi.fn> } {
  return {
    fetchFile: vi.fn((fullName: string, path: string) =>
      Promise.resolve<RepoFile>({ status: 'ok', text: `// ${fullName}/${path}`, truncated: false }),
    ),
  };
}

/** A repo the app read: its README and tree. */
export const DAMDIPEDIA_REPO: StoredRepo = {
  ref: 'DamienLecoq/DamdiPedia',
  full_name: 'DamienLecoq/DamdiPedia',
  description: 'Journal de bord intelligent',
  languages: ['TypeScript'],
  topics: [],
  pushed_at: '2026-12-17T10:00:00Z',
  private: false,
  readme: '# DamdiPedia\nUn journal de bord.',
  tree: ['README.md', 'src/', 'src/main.ts'],
  tree_truncated: false,
  entries: [],
};
