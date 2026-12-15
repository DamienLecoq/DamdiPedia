import {
  docToText,
  normalizeWords,
  type AiProvider,
  type FieldDef,
  type ProposalInput,
  type SetupProposalRequest,
} from '@damdipedia/shared';
import { enrichEntry } from '../../src/entry/enrich';
import { rewriteEntry } from '../../src/entry/rewrite';
import { fileCaptureWithAi } from '../../src/librarian/file';
import type { ContextEntry, ContextType, StoredEntry } from '../../src/librarian/store';
import { askSetupQuestions, proposeSetup } from '../../src/setup/run';
import {
  fakeStore,
  IDS,
  KANA,
  NOW,
  WONDERWALL,
  WONDERWALL_ENTRY,
  WONDERWALL_SESSION,
} from '../fixtures';

// The cases of the model benchmark: each task of the app's AI, told to the real Gemini through the
// app's own code (prompts, schemas, checks). A case gives what was produced, as text a person can
// judge, and checks that say whether it is right. 17 calls per model: under the 20 a day of the
// smallest free quotas.

export type Task = 'librarian' | 'setup_questions' | 'setup_proposal' | 'enrich' | 'rewrite';

export const TASK_NAMES: Record<Task, string> = {
  librarian: 'Bibliothécaire',
  setup_questions: 'Création guidée : questions',
  setup_proposal: 'Création guidée : proposition',
  enrich: 'Étoffer',
  rewrite: 'Réécriture',
};

export interface Check {
  label: string;
  ok: boolean;
}

export interface Outcome {
  /** What the AI produced, as a person reads it. */
  display: string;
  checks: Check[];
}

export interface CaseDeps {
  ai: AiProvider;
  model: string;
}

/** The tokens of the calls, read from what the app logs of them. */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface BenchCase {
  id: string;
  task: Task;
  title: string;
  run: (deps: CaseDeps, usage: Usage) => Promise<Outcome>;
}

/** A check that never throws: an answer shaped otherwise fails it. */
function check(label: string, test: () => boolean): Check {
  try {
    return { label, ok: test() };
  } catch {
    return { label, ok: false };
  }
}

type Store = ReturnType<typeof fakeStore>;

function addUsage(store: Store, usage: Usage) {
  for (const [record] of store.logUsage.mock.calls) {
    usage.inputTokens += record.inputTokens;
    usage.outputTokens += record.outputTokens;
  }
}

function only<Op extends ProposalInput['op']>(proposals: ProposalInput[], op: Op) {
  return proposals.filter(
    (proposal): proposal is Extract<ProposalInput, { op: Op }> => proposal.op === op,
  );
}

function values(fields: Record<string, unknown>): string {
  const shown = Object.entries(fields).map(([key, value]) => `${key} = ${JSON.stringify(value)}`);
  return shown.length > 0 ? shown.join(', ') : '(aucun champ)';
}

/** The proposals as a list a person reads. */
function showProposals(proposals: ProposalInput[]): string {
  if (proposals.length === 0) return '(aucune proposition)';
  return proposals
    .map((proposal) => {
      const title = proposal.preview.title;
      switch (proposal.op) {
        case 'create_entry':
          return `• Créer ${proposal.preview.type_name ?? ''} « ${title} » : ${values(proposal.payload.fields)}`;
        case 'update_entry':
          return `• Modifier « ${title} » : ${values(proposal.payload.fields)}`;
        case 'link':
          return `• Lien vers « ${title} »`;
        case 'add_field':
          return `• Nouveau champ ${proposal.payload.field.label} (${proposal.payload.field.kind}) sur ${proposal.preview.type_name ?? ''}`;
        case 'rewrite_entry':
          return `• Réécrire :\n${proposal.payload.content_text}`;
      }
      return '';
    })
    .join('\n');
}

// The Librarian ---------------------------------------------------------------------------------

async function librarian(
  deps: CaseDeps,
  usage: Usage,
  store: Store,
): Promise<NonNullable<Store['fileWithAi']['mock']['calls'][0]>[0]> {
  try {
    await fileCaptureWithAi(
      { ai: deps.ai, store, model: deps.model, newId: () => crypto.randomUUID() },
      { capture_id: IDS.capture, now: NOW, space_hint: null },
    );
  } finally {
    addUsage(store, usage);
  }
  const filed = store.fileWithAi.mock.calls[0]?.[0];
  if (!filed) throw new Error('Rien de rangé');
  return filed;
}

function showFiled(filed: { session: { content_text: string }; proposals: ProposalInput[] }) {
  return `Séance : ${filed.session.content_text}\n${showProposals(filed.proposals)}`;
}

function capture(text: string) {
  return { id: IDS.capture, raw_text: text, status: 'new' as const };
}

const GAMES = '00000000-0000-4000-8000-0000000000a9';
const GAME = '00000000-0000-4000-8000-0000000000b8';
const SERIES = '00000000-0000-4000-8000-0000000000b9';
const ZELDA = '00000000-0000-4000-8000-0000000000c8';
const MARIO = '00000000-0000-4000-8000-0000000000c9';
const CELESTE = '00000000-0000-4000-8000-0000000000ca';

const GAME_FIELDS: FieldDef[] = [
  {
    key: 'statut',
    label: 'Statut',
    kind: 'status',
    options: [
      { value: 'backlog', label: 'Backlog' },
      { value: 'en_cours', label: 'En cours' },
      { value: 'fini', label: 'Fini' },
      { value: 'abandonne', label: 'Abandonné' },
    ],
  },
  {
    key: 'plateforme',
    label: 'Plateforme',
    kind: 'select',
    options: [
      { value: 'switch_2', label: 'Switch 2' },
      { value: 'pc', label: 'PC' },
    ],
  },
  { key: 'note', label: 'Note', kind: 'rating20' },
  { key: 'cent_pourcent', label: '100 %', kind: 'checkbox' },
  { key: 'serie', label: 'Série', kind: 'entry_ref', ref_type_id: SERIES },
];

const GAME_TYPES: ContextType[] = [
  { id: GAME, name: 'Jeu', fields: GAME_FIELDS, space_ids: [GAMES] },
  { id: SERIES, name: 'Série', fields: [], space_ids: [GAMES] },
];

function gameEntry(id: string, type: string, title: string, fields = {}): ContextEntry {
  return {
    id,
    type_id: type,
    title,
    fields,
    updated_at: '2026-12-01T10:00:00Z',
    space_ids: [GAMES],
  };
}

const gamesSpace = [{ id: GAMES, name: 'Jeux vidéo', description: null }];

const LIBRARIAN: BenchCase[] = [
  {
    id: 'lib-a1',
    task: 'librarian',
    title: 'Séance de guitare (capture A1 de la spec)',
    async run(deps, usage) {
      const filed = await librarian(deps, usage, fakeStore());
      const updates = only(filed.proposals, 'update_entry');
      const creates = only(filed.proposals, 'create_entry');
      const wonderwall = updates.find((update) => update.target_entry_id === IDS.wonderwall);
      return {
        display: showFiled(filed),
        checks: [
          check('Espace Guitare', () => filed.session.space_id === IDS.guitare),
          check(
            'Date et durée (45 min)',
            () => filed.session.date === '2026-12-13' && filed.session.duration_min === 45,
          ),
          check('Wonderwall : appris, capo 2, 87 bpm', () => {
            const fields = wonderwall?.payload.fields ?? {};
            return fields.statut === 'appris' && fields.capo === 2 && fields.bpm === 87;
          }),
          check('Wonderwall : grattage noté', () => {
            const strum = wonderwall?.payload.fields.grattage;
            return typeof strum === 'string' && strum.includes('↓');
          }),
          check(
            'Hotel California créé, à apprendre',
            () =>
              creates.length === 1 &&
              normalizeWords(creates[0]?.payload.title ?? '') === 'hotel california' &&
              creates[0]?.payload.fields.statut === 'a_apprendre',
          ),
          check(
            'Deux liens (Wonderwall, Hotel California)',
            () => only(filed.proposals, 'link').length === 2,
          ),
          check('Aucun champ ajouté', () => only(filed.proposals, 'add_field').length === 0),
        ],
      };
    },
  },
  {
    id: 'lib-links',
    task: 'librarian',
    title: 'Deux jeux, dont un d’une série connue',
    async run(deps, usage) {
      const store = fakeStore({
        capture: capture(
          'Ce soir j’ai commencé Tears of the Kingdom sur Switch 2, deux heures. ' +
            'Un ami m’a aussi conseillé Hollow Knight sur PC.',
        ),
        spaces: gamesSpace,
        types: GAME_TYPES,
        entries: [
          gameEntry(ZELDA, SERIES, 'The Legend of Zelda'),
          gameEntry(MARIO, SERIES, 'Super Mario'),
        ],
        searchable: [],
      });
      const filed = await librarian(deps, usage, store);
      const creates = only(filed.proposals, 'create_entry');
      const game = (name: string) =>
        creates.find((create) => normalizeWords(create.payload.title).includes(name));
      return {
        display: showFiled(filed),
        checks: [
          check('Durée de deux heures', () => filed.session.duration_min === 120),
          check('Tears of the Kingdom : Jeu, en cours, Switch 2', () => {
            const totk = game('tears of the kingdom');
            return (
              totk?.payload.type_id === GAME &&
              totk.payload.fields.statut === 'en_cours' &&
              totk.payload.fields.plateforme === 'switch_2'
            );
          }),
          check(
            'Tears of the Kingdom relié à Zelda',
            () => game('tears of the kingdom')?.payload.fields.serie === ZELDA,
          ),
          check('Hollow Knight : Jeu, backlog', () => {
            const hollow = game('hollow knight');
            return hollow?.payload.type_id === GAME && hollow.payload.fields.statut === 'backlog';
          }),
          check(
            'Hollow Knight relié à rien',
            () => game('hollow knight')?.payload.fields.serie === undefined,
          ),
          check('Aucune série créée', () =>
            creates.every((create) => create.payload.type_id === GAME),
          ),
        ],
      };
    },
  },
  {
    id: 'lib-finish',
    task: 'librarian',
    title: 'Un jeu fini et noté, un autre commencé',
    async run(deps, usage) {
      const store = fakeStore({
        capture: capture(
          'J’ai fini Celeste à 100 % ! Je lui mets 18/20. Du coup j’ai lancé Hades sur PC.',
        ),
        spaces: gamesSpace,
        types: GAME_TYPES,
        entries: [
          gameEntry(CELESTE, GAME, 'Celeste', { statut: 'en_cours', plateforme: 'switch_2' }),
        ],
      });
      const filed = await librarian(deps, usage, store);
      const celeste = only(filed.proposals, 'update_entry').find(
        (update) => update.target_entry_id === CELESTE,
      );
      const creates = only(filed.proposals, 'create_entry');
      return {
        display: showFiled(filed),
        checks: [
          check('Celeste : fini', () => celeste?.payload.fields.statut === 'fini'),
          check('Celeste : 18/20', () => celeste?.payload.fields.note === 18),
          check('Celeste : 100 % coché', () => celeste?.payload.fields.cent_pourcent === true),
          check(
            'Hades créé : en cours, PC',
            () =>
              creates.length === 1 &&
              normalizeWords(creates[0]?.payload.title ?? '').includes('hades') &&
              creates[0]?.payload.fields.statut === 'en_cours' &&
              creates[0].payload.fields.plateforme === 'pc',
          ),
          check('Aucun champ ajouté', () => only(filed.proposals, 'add_field').length === 0),
        ],
      };
    },
  },
  {
    id: 'lib-yesterday',
    task: 'librarian',
    title: 'Une date relative et un progrès',
    async run(deps, usage) {
      const store = fakeStore({
        capture: capture('Hier soir, 30 min sur Wonderwall, je monte à 92 bpm sans erreur.'),
      });
      const filed = await librarian(deps, usage, store);
      const updates = only(filed.proposals, 'update_entry');
      return {
        display: showFiled(filed),
        checks: [
          check('Date d’hier (2026-12-12)', () => filed.session.date === '2026-12-12'),
          check('Durée de 30 min', () => filed.session.duration_min === 30),
          check('Wonderwall : 92 bpm', () =>
            updates.some(
              (update) =>
                update.target_entry_id === IDS.wonderwall && update.payload.fields.bpm === 92,
            ),
          ),
          check('Aucune fiche créée', () => only(filed.proposals, 'create_entry').length === 0),
        ],
      };
    },
  },
  {
    id: 'lib-japanese',
    task: 'librarian',
    title: 'Une leçon de japonais, dans une base qui a aussi de la guitare',
    async run(deps, usage) {
      const store = fakeStore({
        capture: capture(
          'Leçon sur la forme en -te ce matin, 20 minutes d’exercices. ' +
            'Les verbes du groupe 1 me posent encore problème.',
        ),
      });
      const filed = await librarian(deps, usage, store);
      const creates = only(filed.proposals, 'create_entry');
      return {
        display: showFiled(filed),
        checks: [
          check('Espace Japonais', () => filed.session.space_id === IDS.japonais),
          check('Durée de 20 min', () => filed.session.duration_min === 20),
          check('Une Leçon créée sur la forme en -te', () =>
            creates.some(
              (create) =>
                create.payload.type_id === IDS.lecon &&
                /te/.test(normalizeWords(create.payload.title)),
            ),
          ),
          check('Rien sur la guitare', () =>
            filed.proposals.every(
              (proposal) =>
                proposal.target_entry_id !== IDS.wonderwall &&
                !(proposal.op === 'create_entry' && proposal.payload.type_id === IDS.morceau),
            ),
          ),
        ],
      };
    },
  },
  {
    id: 'lib-nothing',
    task: 'librarian',
    title: 'Un récit sans rien à ranger',
    async run(deps, usage) {
      const store = fakeStore({
        capture: capture('Pas joué aujourd’hui, trop fatigué après les cours.'),
      });
      const filed = await librarian(deps, usage, store);
      return {
        display: showFiled(filed),
        checks: [
          check(
            'Aucune fiche créée ni modifiée',
            () =>
              only(filed.proposals, 'create_entry').length === 0 &&
              only(filed.proposals, 'update_entry').length === 0,
          ),
          check('Aucun champ ajouté', () => only(filed.proposals, 'add_field').length === 0),
          check('Pas de durée inventée', () => filed.session.duration_min === null),
        ],
      };
    },
  },
  animeCase(
    'lib-anime-named',
    'Un animé en cours, fini dans un second récit qui le nomme',
    'Ce soir j’ai regardé les deux derniers épisodes de Frieren, j’ai terminé l’animé ! Une fin magnifique, 9/10.',
  ),
  animeCase(
    'lib-anime-unnamed',
    'Un animé en cours, fini dans un second récit qui ne le nomme pas',
    'Ce soir j’ai regardé les deux derniers épisodes, j’ai terminé l’animé ! Une fin magnifique.',
  ),
  {
    id: 'lib-anime-nickname',
    task: 'librarian',
    title: 'Un animé nommé par son abréviation, avec un récit familier',
    async run(deps, usage) {
      const space = '00000000-0000-4000-8000-0000000000aa';
      const type = '00000000-0000-4000-8000-0000000000ba';
      const store = fakeStore({
        capture: capture('J’ai regardé SNK, meilleur animé du monde mamaaaa un 10/10'),
        spaces: [{ id: space, name: 'Animés', description: 'Les animés que je regarde.' }],
        types: animeTypes(space, type),
        entries: [],
      });
      const filed = await librarian(deps, usage, store);
      const created = only(filed.proposals, 'create_entry');
      const anime = created[0];
      return {
        display:
          showFiled(filed) +
          created
            .map((create) => `\nPhrase de contexte : ${create.preview.note ?? '(aucune)'}`)
            .join(''),
        checks: [
          check(
            'Une seule fiche créée, de type Animé',
            () => created.length === 1 && anime?.payload.type_id === type,
          ),
          check('Titre officiel (L’Attaque des Titans)', () =>
            /attaque des titans|shingeki no kyojin|attack on titan/.test(
              normalizeWords(anime?.payload.title ?? ''),
            ),
          ),
          check('10/10 devient 20/20', () => anime?.payload.fields.note === 20),
          check('Phrase de contexte propre (sans « mamaaaa »)', () => {
            const note = anime?.preview.note ?? '';
            return note !== '' && !/(.)\1\1/i.test(note);
          }),
        ],
      };
    },
  },
];

/** An anime space's type, as the guided creation would make it. */
function animeTypes(space: string, type: string): ContextType[] {
  return [
    {
      id: type,
      name: 'Animé',
      fields: [
        {
          key: 'statut',
          label: 'Statut',
          kind: 'status',
          options: [
            { value: 'a_voir', label: 'À voir' },
            { value: 'en_cours', label: 'En cours' },
            { value: 'termine', label: 'Terminé' },
            { value: 'abandonne', label: 'Abandonné' },
          ],
        },
        {
          key: 'plateforme',
          label: 'Plateforme',
          kind: 'select',
          options: [
            { value: 'crunchyroll', label: 'Crunchyroll' },
            { value: 'netflix', label: 'Netflix' },
          ],
        },
        { key: 'note', label: 'Note', kind: 'rating20' },
        { key: 'date_de_fin', label: 'Date de fin', kind: 'date' },
      ],
      space_ids: [space],
    },
  ];
}

// An anime the Librarian created from a first capture ("j'ai commencé Frieren"), in progress; a
// second capture says it is over. Reported on 2026-12-15: the status stayed "en cours".
function animeCase(id: string, title: string, text: string): BenchCase {
  const space = '00000000-0000-4000-8000-0000000000aa';
  const type = '00000000-0000-4000-8000-0000000000ba';
  const frieren = '00000000-0000-4000-8000-0000000000cb';
  const entry: ContextEntry = {
    id: frieren,
    type_id: type,
    title: 'Frieren',
    fields: { statut: 'en_cours', plateforme: 'crunchyroll' },
    updated_at: '2026-12-12T21:00:00Z',
    space_ids: [space],
  };
  return {
    id,
    task: 'librarian',
    title,
    async run(deps, usage) {
      const store = fakeStore({
        capture: capture(text),
        spaces: [{ id: space, name: 'Animés', description: 'Les animés que je regarde.' }],
        types: animeTypes(space, type),
        entries: [entry],
      });
      // The app gives the last entries changed, whatever the text says.
      store.recentEntries.mockResolvedValue([
        {
          id: entry.id,
          type_id: entry.type_id,
          title: entry.title,
          fields: entry.fields,
          updated_at: entry.updated_at,
        },
      ]);
      const filed = await librarian(deps, usage, store);
      const update = only(filed.proposals, 'update_entry').find(
        (proposal) => proposal.target_entry_id === frieren,
      );
      return {
        display: showFiled(filed),
        checks: [
          check('Frieren : terminé', () => update?.payload.fields.statut === 'termine'),
          ...(text.includes('9/10')
            ? [check('Note : 9/10 devient 18/20', () => update?.payload.fields.note === 18)]
            : []),
          check('Date de fin : ce soir', () => update?.payload.fields.date_de_fin === '2026-12-13'),
          check('Aucune fiche créée', () => only(filed.proposals, 'create_entry').length === 0),
          check('Séance reliée à Frieren', () =>
            only(filed.proposals, 'link').some(
              (link) => 'entry_id' in link.payload.to && link.payload.to.entry_id === frieren,
            ),
          ),
        ],
      };
    },
  };
}

// The guided space creation ---------------------------------------------------------------------

function setupDeps(deps: CaseDeps, store: Store) {
  return { ai: deps.ai, store, model: deps.model };
}

const OUT_OF_SCOPE = /rappel|notif|objectif|planning/;

function questionsCase(id: string, title: string, name: string, description: string): BenchCase {
  return {
    id,
    task: 'setup_questions',
    title,
    async run(deps, usage) {
      const store = fakeStore();
      let questions: Array<{ text: string; examples?: string[] }>;
      try {
        ({ questions } = await askSetupQuestions(setupDeps(deps, store), { name, description }));
      } finally {
        addUsage(store, usage);
      }
      return {
        display: questions
          .map(
            (question, index) =>
              `${index + 1}. ${question.text}` +
              (question.examples?.length ? `\n   (${question.examples.join(' · ')})` : ''),
          )
          .join('\n'),
        checks: [
          check('3 à 6 questions', () => questions.length >= 3 && questions.length <= 6),
          check('Des questions qui finissent par « ? »', () =>
            questions.every((question) => question.text.trim().endsWith('?')),
          ),
          check('Rien hors sujet (rappels, objectifs…)', () =>
            questions.every((question) => !OUT_OF_SCOPE.test(normalizeWords(question.text))),
          ),
          check('Des exemples de réponse', () =>
            questions.every((question) => (question.examples?.length ?? 0) >= 2),
          ),
        ],
      };
    },
  };
}

type Proposal = Awaited<ReturnType<typeof proposeSetup>>;

function showProposal(proposal: Proposal): string {
  const types = proposal.types.map((type) => {
    const fields = type.fields.map((field) => {
      const options = field.options?.length
        ? ` : ${field.options.map((option) => option.label).join(', ')}`
        : '';
      const target =
        field.kind === 'entry_ref'
          ? ` → ${proposal.types.find((other) => other.id === field.ref_type_id)?.name ?? '?'}`
          : '';
      return `   - ${field.label} (${field.kind}${target}${options})`;
    });
    return `Type ${type.icon ?? ''} ${type.name}\n${fields.join('\n')}`;
  });
  const views = proposal.views.map(
    (view) =>
      `Vue « ${view.name} » : ${view.layout === 'gallery' ? 'galerie' : 'tableau'} de ${proposal.types.find((type) => type.id === view.type_id)?.name ?? '?'}`,
  );
  const reuse = proposal.reuse.map((reused) => `Reprend le type existant ${reused.type_id}`);
  return [...types, ...views, ...reuse].join('\n');
}

const GAMES_ANSWERS: SetupProposalRequest['answers'] = [
  {
    question: 'Que veux-tu suivre dans cet espace ?',
    answer: 'Les jeux : ceux que je veux faire, ceux en cours et ceux que j’ai finis.',
  },
  {
    question: 'Par quelles étapes passe un jeu ?',
    answer: 'Backlog, en cours, fini ou abandonné.',
  },
  { question: 'Comment notes-tu un jeu ?', answer: 'Une note sur 20, et un avis écrit.' },
  {
    question: 'Que veux-tu garder quand tu finis un jeu ?',
    answer: 'La date de fin, et si je l’ai fait à 100 %.',
  },
  { question: 'Sur quoi joues-tu ?', answer: 'Switch 2 ou PC.' },
  {
    question: 'Comment veux-tu voir tes jeux ?',
    answer:
      'En galerie avec leur jaquette, et une fiche par série (Zelda, Mario…) avec ses jeux reliés.',
  },
];

const BOOKS_ANSWERS: SetupProposalRequest['answers'] = [
  {
    question: 'Que veux-tu suivre dans cet espace ?',
    answer: 'Les livres que je lis : romans, mangas et quelques essais.',
  },
  {
    question: 'Par quelles étapes passe un livre ?',
    answer: 'À lire, en cours, lu, ou abandonné.',
  },
  {
    question: 'Que notes-tu sur un livre ?',
    answer: 'L’auteur, le nombre de pages, une note sur 20 et mes citations préférées.',
  },
  {
    question: 'Comment veux-tu les voir ?',
    answer:
      'Un tableau trié par statut, et une galerie des couvertures. Une fiche par auteur avec ses livres.',
  },
];

function proposalCase(
  id: string,
  title: string,
  name: string,
  description: string,
  answers: SetupProposalRequest['answers'],
  checks: (proposal: Proposal) => Check[],
): BenchCase {
  return {
    id,
    task: 'setup_proposal',
    title,
    async run(deps, usage) {
      const store = fakeStore();
      let proposal: Proposal;
      try {
        proposal = await proposeSetup(setupDeps(deps, store), { name, description, answers });
      } finally {
        addUsage(store, usage);
      }
      return { display: showProposal(proposal), checks: checks(proposal) };
    },
  };
}

function typeNamed(proposal: Proposal, word: string) {
  return proposal.types.find((type) => normalizeWords(type.name).includes(word));
}

const SETUP: BenchCase[] = [
  questionsCase(
    'setup-q-games',
    'Questions pour un espace Jeux vidéo',
    'Jeux vidéo',
    'Les jeux auxquels je joue, sur Switch 2 et sur PC.',
  ),
  questionsCase(
    'setup-q-cooking',
    'Questions pour un espace Cuisine',
    'Cuisine',
    'Les recettes que je teste et celles que je veux essayer.',
  ),
  proposalCase(
    'setup-p-games',
    'Proposition pour les jeux vidéo, avec séries et galerie',
    'Jeux vidéo',
    'Les jeux auxquels je joue, sur Switch 2 et sur PC.',
    GAMES_ANSWERS,
    (proposal) => {
      const game = typeNamed(proposal, 'jeu');
      const series = typeNamed(proposal, 'serie');
      const kinds = game?.fields.map((field) => field.kind) ?? [];
      const status = game?.fields.find((field) => field.kind === 'status');
      return [
        check('Aucun type de guitare ou de japonais repris', () => proposal.reuse.length === 0),
        check('Un type Jeu avec une icône', () => game !== undefined && game.icon !== null),
        check('Statut, note sur 20, date et case à cocher', () =>
          ['status', 'rating20', 'date', 'checkbox'].every((kind) => kinds.includes(kind as never)),
        ),
        check('Statut avec « fini » et « abandonné »', () => {
          const labels = status?.options?.map((option) => normalizeWords(option.label)) ?? [];
          return (
            labels.some((label) => label.includes('fini')) &&
            labels.some((label) => label.includes('abandon'))
          );
        }),
        check(
          'Plateforme avec Switch 2 et PC',
          () =>
            game?.fields.some(
              (field) =>
                field.options?.some((option) => /switch/i.test(option.label)) &&
                field.options.some((option) => /pc/i.test(option.label)),
            ) ?? false,
        ),
        check(
          'Un type Série, relié depuis Jeu',
          () =>
            series !== undefined &&
            game?.fields.some(
              (field) => field.kind === 'entry_ref' && field.ref_type_id === series.id,
            ) === true,
        ),
        check('Une galerie des jeux', () =>
          proposal.views.some((view) => view.layout === 'gallery' && view.type_id === game?.id),
        ),
      ];
    },
  ),
  proposalCase(
    'setup-p-books',
    'Proposition pour des lectures, avec auteurs, tableau et galerie',
    'Lectures',
    'Les livres que je lis et ceux que je veux lire.',
    BOOKS_ANSWERS,
    (proposal) => {
      const book = typeNamed(proposal, 'livre') ?? typeNamed(proposal, 'lecture');
      const author = typeNamed(proposal, 'auteur');
      const kinds = book?.fields.map((field) => field.kind) ?? [];
      const status = book?.fields.find((field) => field.kind === 'status');
      return [
        check('Aucun type repris', () => proposal.reuse.length === 0),
        check('Un type Livre', () => book !== undefined),
        check('Statut avec « à lire », « lu » et « abandonné »', () => {
          const labels = status?.options?.map((option) => normalizeWords(option.label)) ?? [];
          return (
            labels.some((label) => label.includes('a lire')) &&
            labels.some((label) => label === 'lu' || label.startsWith('lu ')) &&
            labels.some((label) => label.includes('abandon'))
          );
        }),
        check(
          'Note sur 20 et nombre de pages',
          () => kinds.includes('rating20') && kinds.includes('number'),
        ),
        check(
          'Un type Auteur, relié depuis Livre',
          () =>
            author !== undefined &&
            book?.fields.some(
              (field) => field.kind === 'entry_ref' && field.ref_type_id === author.id,
            ) === true,
        ),
        check(
          'Un tableau et une galerie des livres',
          () =>
            proposal.views.some((view) => view.layout === 'table' && view.type_id === book?.id) &&
            proposal.views.some((view) => view.layout === 'gallery' && view.type_id === book?.id),
        ),
      ];
    },
  ),
];

// Étoffer and the rewrite -----------------------------------------------------------------------

async function entryProposals(
  deps: CaseDeps,
  usage: Usage,
  store: Store,
  act: typeof enrichEntry | typeof rewriteEntry,
  entryId: string,
): Promise<ProposalInput[]> {
  try {
    await act(
      { ai: deps.ai, store, model: deps.model, newId: () => crypto.randomUUID() },
      { entry_id: entryId, now: NOW },
    );
  } finally {
    addUsage(store, usage);
  }
  return store.storeEntryProposals.mock.calls[0]?.[2] ?? [];
}

function filledFields(proposals: ProposalInput[]): Record<string, unknown> {
  return Object.assign(
    {},
    ...only(proposals, 'update_entry').map((proposal) => proposal.payload.fields),
  ) as Record<string, unknown>;
}

const OTHER_SONG = {
  ...KANA,
  id: '00000000-0000-4000-8000-0000000000c3',
  type_id: IDS.morceau,
  title: 'Don’t Look Back in Anger',
  fields: { statut: 'a_apprendre' },
  space_ids: [IDS.guitare],
};

const CELESTE_ENTRY: StoredEntry = {
  ...WONDERWALL_ENTRY,
  id: CELESTE,
  type_id: GAME,
  title: 'Celeste',
  fields: { statut: 'fini' },
  content: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'fait sur pc avec la manette, le chapitre 7 est super dur' },
        ],
      },
    ],
  },
  content_text: 'fait sur pc avec la manette, le chapitre 7 est super dur',
  type_name: 'Jeu',
  type_fields: GAME_FIELDS,
  space_ids: [GAMES],
};

function notesEntry(title: string, typeName: string, notes: string): StoredEntry {
  return {
    ...WONDERWALL_ENTRY,
    title,
    type_name: typeName,
    content: {
      type: 'doc',
      content: notes
        .split('\n')
        .map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
    },
    content_text: notes,
  };
}

function rewriteCase(
  id: string,
  title: string,
  entry: StoredEntry,
  kept: string[],
  extra: (text: string) => Check[],
): BenchCase {
  return {
    id,
    task: 'rewrite',
    title,
    async run(deps, usage) {
      const proposals = await entryProposals(
        deps,
        usage,
        fakeStore({ entry }),
        rewriteEntry,
        entry.id,
      );
      const proposal = only(proposals, 'rewrite_entry')[0];
      const text = proposal ? docToText(proposal.payload.content) : '';
      return {
        display: text || '(pas de réécriture)',
        checks: [
          check('Une réécriture proposée', () => proposal !== undefined),
          ...kept.map((word) => check(`Garde « ${word} »`, () => text.includes(word))),
          ...extra(text).map((item) => (proposal ? item : { ...item, ok: false })),
        ],
      };
    },
  };
}

const ENTRY: BenchCase[] = [
  {
    id: 'enrich-wonderwall',
    task: 'enrich',
    title: 'Étoffer Wonderwall (capo dans les notes, tempo dans une séance)',
    async run(deps, usage) {
      const store = fakeStore({
        entry: WONDERWALL_ENTRY,
        links: [WONDERWALL_SESSION],
        entries: [WONDERWALL, OTHER_SONG],
      });
      const proposals = await entryProposals(deps, usage, store, enrichEntry, IDS.wonderwall);
      const filled = filledFields(proposals);
      return {
        display: showProposals(proposals),
        checks: [
          check('Capo 2', () => filled.capo === 2),
          check('87 bpm', () => filled.bpm === 87),
          check('Rien d’inventé (grattage vide)', () => filled.grattage === undefined),
          check('Rien d’autre rempli', () =>
            Object.keys(filled).every((key) => key === 'capo' || key === 'bpm'),
          ),
        ],
      };
    },
  },
  {
    id: 'enrich-celeste',
    task: 'enrich',
    title: 'Étoffer Celeste (plateforme dans les notes, pas de note donnée)',
    async run(deps, usage) {
      const store = fakeStore({ entry: CELESTE_ENTRY, entries: [] });
      const proposals = await entryProposals(deps, usage, store, enrichEntry, CELESTE);
      const filled = filledFields(proposals);
      return {
        display: showProposals(proposals),
        checks: [
          check('Plateforme PC', () => filled.plateforme === 'pc'),
          check('Pas de note inventée', () => filled.note === undefined),
          check('Pas de 100 % inventé', () => filled.cent_pourcent === undefined),
          check('Pas de série inventée', () => filled.serie === undefined),
        ],
      };
    },
  },
  rewriteCase(
    'rewrite-java',
    'Réécrire des notes de cours de Java',
    notesEntry(
      'Cours 3',
      'Leçon',
      'cours 3 java\nles types primitif : int (32 bits) long (64bits) attention a l overflow ' +
        'quand on depasse 2147483647\nboolean ca prend true ou false pas 0 ou 1 comme en c\n' +
        'a revoir : les cast implicites',
    ),
    ['2147483647', '32', '64', 'boolean', 'cast'],
    (text) => [
      check('Orthographe corrigée (« primitifs »)', () => /primitifs/.test(text)),
      check('Parle encore du dépassement', () => /overflow|dépassement/i.test(text)),
    ],
  ),
  rewriteCase(
    'rewrite-japanese',
    'Réécrire des notes de japonais en romaji',
    notesEntry(
      'Forme en -te',
      'Leçon',
      'lecon 12 forme en te\ntaberu -> tabete, nomu -> nonde, kaku -> kaite\n' +
        'exception iku -> itte !!\na revoir groupe 1 en -su: hanasu -> hanashite',
    ),
    ['tabete', 'nonde', 'kaite', 'itte', 'hanashite'],
    (text) => [
      check('Accents remis (« leçon » ou « à revoir »)', () => /leçon|à revoir/i.test(text)),
      check('Garde l’exception de iku', () => /iku/.test(text) && /exception/i.test(text)),
    ],
  ),
];

export const CASES: BenchCase[] = [...LIBRARIAN, ...SETUP, ...ENTRY];
