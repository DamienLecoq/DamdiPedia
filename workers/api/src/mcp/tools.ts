import {
  docToText,
  FIELD_SOURCES_KEY,
  fieldValueFromText,
  isHttpUrl,
  formatClock,
  LEVEL_NAMES,
  normalizeWords,
  readFieldValue,
  readSkillLevel,
  skillsOfGoals,
  textToDoc,
  type FieldDef,
  type FieldSource,
  type FieldValue,
  type ProposalInput,
  type ProposalPreview,
  type AiProvider,
} from '@damdipedia/shared';
import { z } from 'zod';
import { daysForAi, periodProblem } from '../base/days';
import { day, difficultiesOf, entryTitle, TIME_ZONE } from '../base/describe';
import { describeGoal } from '../base/goals';
import { shorten } from '../entry/ask';
import { librarianFields } from '../librarian/context';
import {
  isEntryHit,
  StoreError,
  type ContextSpace,
  type ContextType,
  type LibrarianStore,
  type SearchHit,
  type StoredEntry,
  type StoredGoal,
} from '../librarian/store';
import { describeRepo, findRepo, readRepoFile, type RepoReader } from '../github/repos';
import { mixResults, searchByMeaning } from '../search/meaning';
import { Base } from './base';
import type { McpServer, McpTool, ToolResult } from './protocol';

/**
 * The tools of the connector (spec 9): Claude reads the base, tells a session, and proposes changes
 * that are applied only once the user agrees in the conversation. Nothing can be deleted.
 */

export interface McpDeps {
  store: LibrarianStore;
  /** The app's address, for the links Claude cites. */
  appUrl: string;
  now: () => Date;
  newId: () => string;
  /** Files of the repos of the base, read on demand. */
  repos: RepoReader;
  /**
   * Makes the meaning prints of the search (step 11), made when a search needs it; without it,
   * the search goes by words.
   */
  ai?: () => AiProvider;
}

const SEARCH_LIMIT = 10;
const SEARCH_MAX = 25;
const SESSIONS_LIMIT = 20;
const SESSIONS_MAX = 50;
const MAX_OPERATIONS = 20;
const REPO_README_CHARS = 30_000;
const REPO_FILE_CHARS = 50_000;
const MAX_APPLY = 50;
const TRAININGS_LIMIT = 20;
const TRAININGS_MAX = 50;

export const INSTRUCTIONS = `DamdiPedia est le journal de bord personnel de l'utilisateur : ses espaces (domaines d'apprentissage ou de vie), ses fiches, ses séances, ses compétences et ses fichiers.
- Avant de répondre sur ce qu'il a fait, appris ou noté, lis sa base (search, get_entry, list_sessions, list_days…) plutôt que de supposer. Cite les fiches et séances utilisées avec leur lien (url).
- Quand il te raconte ce qu'il vient de faire (une séance de travail, d'entraînement, de pratique), enregistre-le avec log_session.
- Pour créer ou changer des fiches, relier des fiches, ajouter une preuve à une compétence ou cocher une chose à savoir : appelle propose_changes, montre-lui le résumé rendu, et n'appelle apply_proposals qu'après son accord explicite dans la conversation.
- Rien ne peut être supprimé par ce connecteur : pour supprimer, il passe par l'application.`;

// Inputs ------------------------------------------------------------------------------------------

const id = z.string().trim().describe("L'id d'une fiche, tel que les autres outils le donnent.");

const inputs = {
  search: z.object({
    query: z.string().trim().min(1).describe('Ce qui est cherché, en quelques mots.'),
    space: z.string().optional().describe('Seulement dans cet espace : son id ou son nom.'),
    type: z.string().optional().describe('Seulement les fiches de ce type : son id ou son nom.'),
    limit: z.number().int().min(1).max(SEARCH_MAX).optional(),
  }),
  get_entry: z.object({ id }),
  list_spaces: z.object({}),
  get_space_overview: z.object({
    space: z.string().trim().min(1).describe("L'espace : son id ou son nom."),
  }),
  list_sessions: z.object({
    space: z.string().optional().describe('Seulement dans cet espace : son id ou son nom.'),
    from: z.iso.date().optional().describe('Depuis ce jour inclus (AAAA-MM-JJ).'),
    to: z.iso.date().optional().describe("Jusqu'à ce jour inclus (AAAA-MM-JJ)."),
    limit: z.number().int().min(1).max(SESSIONS_MAX).optional(),
  }),
  list_days: z.object({
    from: z.iso.date().describe('Le premier jour (AAAA-MM-JJ).'),
    to: z.iso.date().describe('Le dernier jour, inclus (AAAA-MM-JJ). Un an au plus.'),
  }),
  list_trainings: z.object({
    space: z.string().optional().describe('Seulement dans cet espace : son id ou son nom.'),
    target: id
      .optional()
      .describe('Seulement ceux qui visent cette compétence ou cette fiche (son id).'),
    limit: z.number().int().min(1).max(TRAININGS_MAX).optional(),
  }),
  get_skill_tree: z.object({
    space: z.string().optional().describe('Seulement dans cet espace : son id ou son nom.'),
  }),
  get_skill: z.object({ id: id.describe("L'id d'une compétence.") }),
  get_profile: z.object({}),
  search_sources: z.object({
    query: z
      .string()
      .trim()
      .min(1)
      .describe('Les mots à chercher dans les fichiers et les transcriptions.'),
  }),
  get_transcript: z.object({
    id: z
      .string()
      .trim()
      .describe("L'id d'une transcription, tel que get_entry ou search_sources le donne."),
    from: z.number().min(0).optional().describe('Depuis cet horaire, en secondes.'),
  }),
  read_repo: z.object({
    repo: z
      .string()
      .trim()
      .min(1)
      .describe('« propriétaire/nom », son adresse, ou son nom seul (« tank-game »).'),
  }),
  read_repo_file: z.object({
    repo: z.string().trim().min(1).describe('« propriétaire/nom ».'),
    path: z
      .string()
      .trim()
      .min(1)
      .describe('Le chemin du fichier, pris dans la liste de read_repo.'),
  }),
  log_session: z.object({
    space: z.string().trim().min(1).describe("L'espace de la séance : son id ou son nom."),
    text: z
      .string()
      .trim()
      .min(1)
      .max(20000)
      .describe(
        "Ce qu'il a fait, à la première personne, tel qu'il l'a raconté (remis au propre, rien d'inventé).",
      ),
    date: z.iso
      .date()
      .optional()
      .describe("Le jour de la séance (AAAA-MM-JJ) ; par défaut aujourd'hui."),
    duration_min: z
      .number()
      .int()
      .min(0)
      .max(1440)
      .optional()
      .describe('La durée en minutes, si connue.'),
    difficulties: z
      .array(z.string().trim().min(1).max(300))
      .max(10)
      .optional()
      .describe('Ce qui bloque encore, une difficulté par élément, seulement s’il le dit.'),
  }),
  propose_changes: z.object({
    session_id: id
      .optional()
      .describe(
        "La séance dont viennent ces changements (celle rendue par log_session) : nécessaire pour add_evidence, et les propositions s'affichent avec elle dans l'application.",
      ),
    operations: z
      .array(
        z.discriminatedUnion('op', [
          z.object({
            op: z.literal('create_entry'),
            type_id: z.string().describe('Le type de la nouvelle fiche (id, voir list_spaces).'),
            space_id: z
              .string()
              .optional()
              .describe(
                "L'espace où la ranger ; par défaut celui de la séance, ou où le type sert.",
              ),
            title: z.string().trim().min(1).max(200),
            fields: z
              .record(z.string(), z.string())
              .optional()
              .describe(
                "Valeurs des champs, par clé (voir list_spaces), écrites en texte ; pour un lien vers une fiche, l'id de la fiche.",
              ),
            note: z.string().max(5000).optional().describe('Un texte pour les notes de la fiche.'),
            sources: z
              .record(z.string(), z.string())
              .optional()
              .describe(
                "Pour une valeur trouvée sur le web : l'adresse de la page qui la donne, par clé de champ (celles marquées web: true dans list_spaces). L'application l'affiche à côté de la valeur.",
              ),
            reason: z.string().max(300).optional(),
          }),
          z.object({
            op: z.literal('update_entry'),
            entry_id: z.string(),
            fields: z.record(z.string(), z.string()).describe('Les nouvelles valeurs, par clé.'),
            sources: z
              .record(z.string(), z.string())
              .optional()
              .describe(
                "Pour une valeur trouvée sur le web : l'adresse de la page qui la donne, par clé de champ (celles marquées web: true dans list_spaces). L'application l'affiche à côté de la valeur.",
              ),
            reason: z.string().max(300).optional(),
          }),
          z.object({
            op: z.literal('link'),
            from_id: z
              .string()
              .describe('Une fiche (id), ou "new:N" pour la fiche créée par la N-ième opération.'),
            to_id: z.string().describe('Une fiche (id), ou "new:N".'),
            kind: z
              .enum(['related_to', 'mentions'])
              .describe('related_to : liée à ; mentions : mentionne.'),
            reason: z.string().max(300).optional(),
          }),
          z.object({
            op: z.literal('add_evidence'),
            skill_id: z.string().describe('La compétence travaillée pendant la séance.'),
            note: z
              .string()
              .max(500)
              .optional()
              .describe('Ce que la séance montre, ou la difficulté.'),
            reason: z.string().max(300).optional(),
          }),
          z.object({
            op: z.literal('check_item'),
            item_id: z.string().describe('La chose à savoir acquise (id, voir get_skill).'),
            reason: z.string().max(300).optional(),
          }),
        ]),
      )
      .min(1)
      .max(MAX_OPERATIONS),
  }),
  apply_proposals: z.object({
    proposal_ids: z
      .array(z.string())
      .min(1)
      .max(MAX_APPLY)
      .describe("Les ids rendus par propose_changes que l'utilisateur a acceptés."),
  }),
} satisfies Record<string, z.ZodObject>;

type ToolName = keyof typeof inputs;
type Operation = z.infer<(typeof inputs)['propose_changes']>['operations'][number];

const READ = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const TOOLS: Array<Omit<McpTool, 'inputSchema'> & { name: ToolName }> = [
  {
    name: 'search',
    title: 'Chercher dans la base',
    description:
      "Cherche des fiches et des séances : celles qui contiennent les mots (titre, notes, champs), puis celles qui en parlent avec d'autres mots. Rend leurs ids, liens et un extrait.",
    annotations: READ,
  },
  {
    name: 'get_entry',
    title: 'Lire une fiche',
    description:
      'Lit une fiche en entier : ses champs, ses notes, ses liens ; pour une compétence, son niveau et ses choses à savoir.',
    annotations: READ,
  },
  {
    name: 'list_spaces',
    title: 'Lister les espaces',
    description:
      "Liste les espaces, avec les types de fiches de chacun et leurs champs (clé, genre, choix possibles) : ce qu'il faut pour proposer une fiche. Un espace peut avoir un carnet Gemini Notebook (gemini_notebook_url), où se font les révisions et les examens blancs sur ses documents de cours.",
    annotations: READ,
  },
  {
    name: 'get_space_overview',
    title: "Vue d'ensemble d'un espace",
    description:
      'Un espace en bref : ses types, ses dernières séances, ses compétences avec leur niveau, ses objectifs.',
    annotations: READ,
  },
  {
    name: 'list_sessions',
    title: 'Lister les séances',
    description:
      'Les séances, les plus récentes d’abord, avec leurs difficultés ; filtrables par espace et par dates.',
    annotations: READ,
  },
  {
    name: 'list_days',
    title: 'Lire les journées',
    description:
      "Ce que chaque jour d'une période a contenu : la note que l'utilisateur lui a donnée (sur 5) et son mot, ses séances, ce qui a avancé (niveaux, choses apprises, objectifs, statuts, nombres) et les fiches ajoutées. Jusqu'à un mois, jour par jour ; au-delà, le récap de la période (temps par espace et par mois, ce qui a avancé), les objectifs de l'année et les jours dont il a dit quelque chose. À lire pour raconter ou résumer une journée, une semaine, un mois ou une année.",
    annotations: READ,
  },
  {
    name: 'list_trainings',
    title: 'Lister les entraînements',
    description:
      'Les entraînements faits dans l’app, les plus récents d’abord : leur format, ce qu’ils visent, leur score, s’ils viennent de sa base ou de connaissances générales, et la séance qui les raconte ; filtrables par espace et par compétence ou fiche visée.',
    annotations: READ,
  },
  {
    name: 'get_skill_tree',
    title: 'Compétences et objectifs',
    description:
      "Les compétences (d'un espace ou de tous) avec leur niveau, ce qui est acquis et ce qui reste, et les prérequis entre elles ; et les objectifs, ceux d'une année par exemple : leur état, l'année ou le jour visé, les compétences qui les servent. Sans espace, tous ses objectifs, y compris ceux qui ne sont dans aucun espace. Un objectif encore ouvert est une envie, pas un retard à signaler.",
    annotations: READ,
  },
  {
    name: 'get_skill',
    title: 'Lire une compétence',
    description:
      'Une compétence : son niveau, ses choses à savoir avec leurs ids (pour check_item), ses preuves (séances) et ses liens.',
    annotations: READ,
  },
  {
    name: 'get_profile',
    title: 'Profil',
    description:
      "Le profil de l'utilisateur en bref : ses niveaux par espace et ce qu'il a noté pour l'IA.",
    annotations: READ,
  },
  {
    name: 'search_sources',
    title: 'Chercher dans les fichiers',
    description:
      'Cherche dans le texte des fichiers joints aux fiches (PDF, PowerPoint, texte) et dans les transcriptions des cours enregistrés : rend les pages ou diapositives trouvées, et les moments de cours avec leur horaire, chacun avec son lien.',
    annotations: READ,
  },
  {
    name: 'get_transcript',
    title: 'Lire une transcription',
    description:
      "La transcription d'un cours enregistré (vidéo ou audio d'une fiche) : ce qui est dit, segment par segment, avec l'horaire de chacun et son lien.",
    annotations: READ,
  },
  {
    name: 'read_repo',
    title: 'Lire un repo GitHub',
    description:
      "Un repo GitHub de la base (celui d'un lien dans un champ d'une fiche) : description, langages, README, liste des fichiers et fiches qui le contiennent. Le nom seul du repo suffit ; s'il est inconnu, la réponse donne les repos de la base.",
    annotations: READ,
  },
  {
    name: 'read_repo_file',
    title: "Lire un fichier d'un repo",
    description:
      "Lit un fichier d'un repo GitHub de la base, par son chemin (pris dans la liste de read_repo).",
    annotations: READ,
  },
  {
    name: 'log_session',
    title: 'Enregistrer une séance',
    description:
      "Enregistre dans le journal ce que l'utilisateur vient de faire, aussitôt (pas besoin de son accord). Rend l'id de la séance, à donner à propose_changes pour la relier à ce qu'elle touche.",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'propose_changes',
    title: 'Proposer des changements',
    description:
      "Prépare des changements (créer ou modifier des fiches, relier, ajouter une preuve, cocher une chose à savoir) sans les appliquer. Rend un résumé et les ids des propositions : montre le résumé à l'utilisateur et demande son accord. Pour compléter une fiche depuis le web, cherche chaque valeur sur le web (les champs marqués web: true), puis donne-la avec la page qui la donne dans sources ; une valeur que tu ne trouves pas ne se propose pas.",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'apply_proposals',
    title: 'Appliquer les propositions',
    description:
      "Applique des propositions de propose_changes. À n'appeler qu'après l'accord explicite de l'utilisateur dans la conversation, avec les seuls ids qu'il a acceptés.",
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
];

export const MCP_TOOLS: McpTool[] = TOOLS.map((tool) => ({
  ...tool,
  inputSchema: z.toJSONSchema(inputs[tool.name], { io: 'input' }),
}));

// Results -----------------------------------------------------------------------------------------

function ok(data: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}

function refused(message: string): ToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** Problems with what Claude gave, each on its line, for it to fix and try again. */
class Refused extends Error {
  constructor(problems: string[]) {
    super(problems.join('\n'));
    this.name = 'Refused';
  }
}

function zodProblems(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.join('.');
    return path ? `${path} : ${issue.message}` : issue.message;
  });
}

const STORE_MESSAGES: Partial<Record<StoreError['code'], string>> = {
  not_found: 'Introuvable : vérifie les ids donnés.',
  proposal_decided:
    'Ces propositions sont déjà décidées, ou ne viennent pas de propose_changes : vérifie les ids.',
  invalid: 'Opération refusée par la base.',
};

// The server --------------------------------------------------------------------------------------

export function createMcpServer(deps: McpDeps): McpServer {
  const base = new Base(deps.store, deps.appUrl);
  return {
    instructions: INSTRUCTIONS,
    tools: MCP_TOOLS,
    async call(name, args) {
      const input = (inputs as Record<string, z.ZodObject | undefined>)[name];
      if (!input) return refused(`Outil inconnu : ${name}.`);
      const parsed = input.safeParse(args);
      if (!parsed.success) return refused(zodProblems(parsed.error).join('\n'));
      try {
        return ok(await run(name as ToolName, parsed.data, base, deps));
      } catch (error) {
        if (error instanceof Refused) return refused(error.message);
        if (error instanceof StoreError) {
          const message = STORE_MESSAGES[error.code];
          if (message) return refused(message);
        }
        throw error;
      }
    },
  };
}

async function run(
  name: ToolName,
  args: Record<string, unknown>,
  base: Base,
  deps: McpDeps,
): Promise<Record<string, unknown>> {
  switch (name) {
    case 'search':
      return search(inputs.search.parse(args), base, deps.ai?.());
    case 'get_entry':
      return {
        entry: await base.describeEntry(await entryOf(base, inputs.get_entry.parse(args).id)),
      };
    case 'list_spaces':
      return listSpaces(base);
    case 'get_space_overview':
      return spaceOverview(await spaceOf(base, inputs.get_space_overview.parse(args).space), base);
    case 'list_sessions':
      return listSessions(inputs.list_sessions.parse(args), base);
    case 'list_days':
      return listDays(inputs.list_days.parse(args), base);
    case 'list_trainings':
      return listTrainings(inputs.list_trainings.parse(args), base);
    case 'get_skill_tree':
      return skillTree(await optionalSpace(base, inputs.get_skill_tree.parse(args).space), base);
    case 'get_skill':
      return getSkill(inputs.get_skill.parse(args).id, base);
    case 'get_profile':
      return { profile: (await deps.store.getProfile()) || '(vide)' };
    case 'search_sources':
      return searchSources(inputs.search_sources.parse(args).query, base);
    case 'get_transcript':
      return getTranscript(inputs.get_transcript.parse(args), base);
    case 'read_repo': {
      const value = inputs.read_repo.parse(args).repo;
      const found = await findRepo(deps.store, value);
      if (!found.repo) throw new Refused([found.error]);
      return {
        ...describeRepo(found.repo, REPO_README_CHARS),
        entries: found.repo.entries.map((entry) => ({
          id: entry.id,
          title: entry.title,
          url: base.entryUrl(entry.id),
        })),
      };
    }
    case 'read_repo_file': {
      const { repo, path } = inputs.read_repo_file.parse(args);
      const file = await readRepoFile(deps.store, deps.repos, repo, path, REPO_FILE_CHARS);
      if (!file.ok) throw new Refused([file.error]);
      return {
        repo: file.repo,
        path: file.path,
        url: `https://github.com/${file.repo}/blob/HEAD/${file.path}`,
        text: file.text,
        ...(file.truncated ? { truncated: true } : {}),
      };
    }
    case 'log_session':
      return logSession(inputs.log_session.parse(args), base, deps);
    case 'propose_changes':
      return proposeChanges(inputs.propose_changes.parse(args), base, deps);
    case 'apply_proposals':
      return applyProposals(inputs.apply_proposals.parse(args).proposal_ids, base);
  }
}

// Reading -----------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function entryOf(base: Base, value: string): Promise<StoredEntry> {
  const entry = UUID.test(value) ? await base.store.getEntry(value) : null;
  if (!entry || entry.deleted_at !== null) {
    throw new Refused([`Fiche introuvable : ${value}. Cherche-la d'abord avec search.`]);
  }
  return entry;
}

async function spaceOf(base: Base, value: string): Promise<ContextSpace> {
  const space = await base.space(value);
  if (space) return space;
  const names = (await base.spaces()).map((one) => `« ${one.name} »`);
  throw new Refused([
    `Espace inconnu : ${value}.`,
    names.length > 0 ? `Ses espaces : ${names.join(', ')}.` : "Il n'a encore aucun espace.",
  ]);
}

async function optionalSpace(base: Base, value: string | undefined): Promise<ContextSpace | null> {
  return value && value.trim() !== '' ? spaceOf(base, value) : null;
}

async function typeOf(base: Base, value: string | undefined): Promise<ContextType | null> {
  if (!value || value.trim() === '') return null;
  const key = normalizeWords(value);
  const types = await base.types();
  const type =
    types.find((one) => one.id === value.trim()) ??
    types.find((one) => normalizeWords(one.name) === key);
  if (!type) throw new Refused([`Type inconnu : ${value}. Les types sont dans list_spaces.`]);
  return type;
}

async function search(
  args: z.infer<(typeof inputs)['search']>,
  base: Base,
  ai: AiProvider | undefined,
): Promise<Record<string, unknown>> {
  const space = await optionalSpace(base, args.space);
  const type = await typeOf(base, args.type);
  const limit = args.limit ?? SEARCH_LIMIT;
  const filters = { spaceId: space?.id ?? null, typeId: type?.id ?? null };
  // By its words and by its meaning (step 11).
  const [hits, close] = await Promise.all([
    base.store.searchAll(args.query, { ...filters, limit: limit * 2 }),
    ai ? searchByMeaning({ ai, store: base.store }, args.query, { ...filters, limit }) : [],
  ]);
  const entries = mixResults(hits.filter(isEntryHit), close, limit);
  return { results: await Promise.all(entries.map((hit) => base.describeHit(hit))) };
}

async function listSpaces(base: Base): Promise<Record<string, unknown>> {
  const [spaces, types] = await Promise.all([base.spaces(), base.types()]);
  return {
    spaces: spaces.map((space) => ({
      id: space.id,
      name: space.name,
      url: base.spaceUrl(space.id),
      ...(space.description ? { description: space.description } : {}),
      ...(space.notebook_url ? { gemini_notebook_url: space.notebook_url } : {}),
      types: types
        .filter((type) => !type.system_kind && type.space_ids.includes(space.id))
        .map((type) => ({ id: type.id, name: type.name, fields: base.describeDefs(type.fields) })),
    })),
    other_types: types
      .filter((type) => !type.system_kind && type.space_ids.length === 0)
      .map((type) => ({ id: type.id, name: type.name, fields: base.describeDefs(type.fields) })),
  };
}

function itemsSummary(items: ReadonlyArray<{ label: string; done: boolean }>) {
  return {
    known: items.filter((item) => item.done).map((item) => item.label),
    to_see: items.filter((item) => !item.done).map((item) => item.label),
  };
}

async function spaceOverview(space: ContextSpace, base: Base): Promise<Record<string, unknown>> {
  const [types, sessions, tree, goals] = await Promise.all([
    base.types(),
    base.store.listSessions({ spaceId: space.id, from: null, to: null, limit: 5 }),
    base.store.skillTree(space.id),
    base.store.listGoals(space.id),
  ]);
  return {
    space: {
      id: space.id,
      name: space.name,
      url: base.spaceUrl(space.id),
      ...(space.description ? { description: space.description } : {}),
    },
    types: types
      .filter((type) => !type.system_kind && type.space_ids.includes(space.id))
      .map((type) => ({ id: type.id, name: type.name })),
    last_sessions: sessions.map((session) => sessionSummary(session, base)),
    skills: tree.skills.map((skill) => ({
      id: skill.id,
      url: base.entryUrl(skill.id),
      title: skill.title,
      level: LEVEL_NAMES[readSkillLevel({ level: skill.level })],
      known: skill.items.filter((item) => item.done).length,
      total: skill.items.length,
    })),
    goals: goals.map((goal) => goalSummary(goal, base)),
  };
}

function goalSummary(goal: StoredGoal, base: Base): Record<string, unknown> {
  return {
    id: goal.id,
    url: base.entryUrl(goal.id),
    title: entryTitle(goal.title, 'goal', {}),
    ...describeGoal(goal),
  };
}

function sessionSummary(
  session: Awaited<ReturnType<LibrarianStore['listSessions']>>[number],
  base: Base,
): Record<string, unknown> {
  const difficulties = difficultiesOf(session.fields);
  return {
    id: session.id,
    url: base.entryUrl(session.id),
    date: day(session.fields.date) ?? session.created_at.slice(0, 10),
    title: entryTitle(session.title, 'session', session.fields),
    ...(typeof session.fields.duration_min === 'number'
      ? { duration_min: session.fields.duration_min }
      : {}),
    text: shorten(session.content_text, 600),
    ...(difficulties.length > 0 ? { difficulties } : {}),
  };
}

async function listSessions(
  args: z.infer<(typeof inputs)['list_sessions']>,
  base: Base,
): Promise<Record<string, unknown>> {
  const space = await optionalSpace(base, args.space);
  const sessions = await base.store.listSessions({
    spaceId: space?.id ?? null,
    from: args.from ?? null,
    to: args.to ?? null,
    limit: args.limit ?? SESSIONS_LIMIT,
  });
  return {
    sessions: await Promise.all(
      sessions.map(async (session) => ({
        ...sessionSummary(session, base),
        spaces: await base.spaceNames(session.space_ids),
      })),
    ),
  };
}

async function listDays(
  { from, to }: z.infer<(typeof inputs)['list_days']>,
  base: Base,
): Promise<Record<string, unknown>> {
  const problem = periodProblem(from, to);
  if (problem) throw new Refused([problem]);
  const [spaces, types] = await Promise.all([base.spaces(), base.types()]);
  return daysForAi(
    base.store,
    { from, to },
    { spaces, types },
    {
      entry: (id, title) => ({ id, url: base.entryUrl(id), title }),
      day: (day) => ({ url: base.dayUrl(day) }),
    },
  );
}

const FORMAT_NAMES: Record<string, string> = {
  open: 'questions ouvertes',
  mcq: 'QCM',
  flashcard: 'flashcards',
  translation: 'traduction',
  recognition: 'reconnaissance',
  handwriting: 'écriture manuscrite',
  code: 'code',
  reverse_explanation: 'explication inverse',
  practical: 'défi pratique',
};

async function listTrainings(
  args: z.infer<(typeof inputs)['list_trainings']>,
  base: Base,
): Promise<Record<string, unknown>> {
  const space = await optionalSpace(base, args.space);
  const target = args.target ? await entryOf(base, args.target) : null;
  const trainings = await base.store.listTrainings({
    spaceId: space?.id ?? null,
    targetId: target?.id ?? null,
    limit: args.limit ?? TRAININGS_LIMIT,
  });
  return {
    trainings: await Promise.all(
      trainings.map(async (training) => {
        const { fields } = training;
        const format = typeof fields.format === 'string' ? fields.format : null;
        const sessionId = typeof fields.session_id === 'string' ? fields.session_id : null;
        return {
          id: training.id,
          url: base.entryUrl(training.id),
          date: training.created_at.slice(0, 10),
          title: training.title,
          ...(format ? { format: FORMAT_NAMES[format] ?? format } : {}),
          status: fields.status === 'done' ? 'terminé' : 'en cours',
          ...(typeof fields.score === 'number' ? { score_percent: fields.score } : {}),
          knowledge:
            fields.generator === 'local'
              ? 'sans IA, depuis sa base'
              : fields.knowledge === 'base_general'
                ? 'sa base et des connaissances générales'
                : 'sa base seulement',
          targets: training.targets.map((one) => ({
            id: one.id,
            url: base.entryUrl(one.id),
            title: one.title,
          })),
          spaces: await base.spaceNames(training.space_ids),
          ...(sessionId ? { session_url: base.entryUrl(sessionId) } : {}),
        };
      }),
    ),
  };
}

async function skillTree(space: ContextSpace | null, base: Base): Promise<Record<string, unknown>> {
  const [tree, goals] = await Promise.all([
    base.store.skillTree(space?.id ?? null),
    base.store.listGoals(space?.id ?? null),
  ]);
  const titles = new Map(tree.skills.map((skill) => [skill.id, skill.title]));
  const served = skillsOfGoals(tree.links, tree.skills);
  return {
    skills: await Promise.all(
      tree.skills.map(async (skill) => ({
        id: skill.id,
        url: base.entryUrl(skill.id),
        title: skill.title,
        level: LEVEL_NAMES[readSkillLevel({ level: skill.level })],
        spaces: await base.spaceNames(skill.space_ids),
        ...itemsSummary(skill.items),
      })),
    ),
    goals: await Promise.all(
      goals.map(async (goal) => {
        const skills = served.get(goal.id) ?? [];
        return {
          ...goalSummary(goal, base),
          spaces: await base.spaceNames(goal.space_ids),
          ...(skills.length > 0
            ? { skills: skills.map(({ id: skillId, title }) => ({ id: skillId, title })) }
            : {}),
        };
      }),
    ),
    links: tree.links.flatMap((link) => {
      const from = titles.get(link.from_id);
      const to = titles.get(link.to_id);
      const words: Record<string, string> = {
        prerequisite_of: 'est un prérequis de',
        part_of: 'fait partie de',
        related_to: 'sert',
      };
      return from && to && words[link.kind]
        ? [{ from_id: link.from_id, to_id: link.to_id, text: `${from} ${words[link.kind]} ${to}` }]
        : [];
    }),
  };
}

async function getSkill(value: string, base: Base): Promise<Record<string, unknown>> {
  const entry = await entryOf(base, value);
  if (entry.system_kind !== 'skill') {
    throw new Refused([`Ce n'est pas une compétence : « ${entry.title} ». Lis-la avec get_entry.`]);
  }
  return { skill: await base.describeEntry(entry) };
}

async function searchSources(query: string, base: Base): Promise<Record<string, unknown>> {
  const hits = await base.store.searchAll(query, {
    spaceId: null,
    typeId: null,
    limit: SEARCH_MAX * 2,
  });
  const found = hits.filter((hit) => !isEntryHit(hit)).slice(0, SEARCH_LIMIT);
  const pages = found.filter((hit): hit is SearchHit & { file_id: string } => hit.file_id !== null);
  const moments = found.filter(
    (hit): hit is SearchHit & { transcript_id: string; start_s: number } =>
      typeof hit.transcript_id === 'string' && typeof hit.start_s === 'number',
  );
  return {
    pages: await Promise.all(pages.map((hit) => base.describePage(hit))),
    ...(moments.length > 0
      ? { moments: await Promise.all(moments.map((hit) => base.describeMoment(hit))) }
      : {}),
  };
}

/** Segments given at once: about an hour of course. */
const TRANSCRIPT_SEGMENTS = 400;

async function getTranscript(
  { id: value, from }: z.infer<(typeof inputs)['get_transcript']>,
  base: Base,
): Promise<Record<string, unknown>> {
  const transcript = UUID.test(value) ? await base.store.getTranscript(value) : null;
  if (!transcript) {
    throw new Refused([`Transcription introuvable : ${value}. Son id est dans get_entry.`]);
  }
  const all = await base.store.transcriptSegments(transcript.id, 10_000);
  const after = all.filter((segment) => segment.start_s >= (from ?? 0));
  const shown = after.slice(0, TRANSCRIPT_SEGMENTS);
  const next = after[TRANSCRIPT_SEGMENTS];
  return {
    transcript: {
      id: transcript.id,
      entry_id: transcript.entry_id,
      recording: transcript.name,
      duration: formatClock(transcript.duration_s),
      language: transcript.language,
      ...(transcript.status === 'done'
        ? {}
        : { unfinished: `transcrite jusqu'à ${formatClock(transcript.done_s)}` }),
      url: base.entryUrl(transcript.entry_id),
    },
    segments: shown.map((segment) => ({
      at: formatClock(segment.start_s),
      start_s: Math.floor(segment.start_s),
      text: segment.text,
    })),
    ...(next ? { more: `La suite : get_transcript avec from = ${Math.floor(next.start_s)}.` } : {}),
  };
}

// Writing -----------------------------------------------------------------------------------------

function today(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

async function logSession(
  args: z.infer<(typeof inputs)['log_session']>,
  base: Base,
  deps: McpDeps,
): Promise<Record<string, unknown>> {
  const space = await spaceOf(base, args.space);
  const content = textToDoc(args.text);
  const difficulties = (args.difficulties ?? []).map((line) => line.replace(/\s+/g, ' ').trim());
  const date = args.date ?? today(deps.now());
  const { sessionId } = await deps.store.logSession({
    rawText: args.text,
    session: {
      space_id: space.id,
      date,
      duration_min: args.duration_min ?? null,
      content,
      content_text: docToText(content),
      difficulties: difficulties.length > 0 ? difficulties.join('\n') : null,
    },
  });
  return {
    session_id: sessionId,
    url: base.entryUrl(sessionId),
    space: space.name,
    date,
    next: 'Séance enregistrée. Pour la relier aux fiches et compétences dont elle parle, appelle propose_changes avec ce session_id.',
  };
}

interface Checked {
  proposal: ProposalInput;
  /** One line of the summary shown to the user. */
  line: string;
}

/** What propose_changes knows while it checks the operations in order. */
interface Proposing {
  base: Base;
  deps: McpDeps;
  session: StoredEntry | null;
  /** By the operation's number (1-based): the entries created, for "new:N". */
  created: Map<number, { id: string; title: string; type_name: string }>;
  titles: Set<string>;
  problems: string[];
}

function fieldsText(
  values: ReadonlyArray<{ def: FieldDef; text: string }>,
  sources: Readonly<Record<string, FieldSource>> = {},
): string {
  return values.length > 0
    ? ` : ${values
        .map(({ def, text }) => {
          const source = sources[def.key];
          return `${def.label} = ${text}${source ? ` (source : ${new URL(source.url).hostname})` : ''}`;
        })
        .join(', ')}`
    : '';
}

/**
 * The pages the values come from, for the fields given a value here: an address that is not a web
 * page, or for a field without a value, is noted as a problem.
 */
function readSources(
  written: Record<string, string> | undefined,
  values: ReadonlyMap<string, unknown>,
  where: string,
  context: Proposing,
): Record<string, FieldSource> {
  const sources: Record<string, FieldSource> = {};
  for (const [key, url] of Object.entries(written ?? {})) {
    if (!values.has(key)) {
      context.problems.push(`${where} : source pour « ${key} », qui ne reçoit pas de valeur ici.`);
    } else if (!isHttpUrl(url.trim())) {
      context.problems.push(
        `${where} : la source de « ${key} » doit être une adresse web (https://…).`,
      );
    } else {
      sources[key] = { url: url.trim(), date: today(context.deps.now()) };
    }
  }
  return sources;
}

/** The values to write, with the pages they come from. */
function payloadFields(
  values: ReadonlyArray<[string, { value: FieldValue }]>,
  sources: Record<string, FieldSource>,
): Record<string, unknown> {
  const fields: Record<string, unknown> = Object.fromEntries(
    values.map(([key, { value }]) => [key, value]),
  );
  if (Object.keys(sources).length > 0) fields[FIELD_SOURCES_KEY] = sources;
  return fields;
}

/** Values written as text, read against the type's fields; problems are noted, not thrown. */
async function readValues(
  type: { fields: FieldDef[]; name: string },
  written: Record<string, string>,
  self: string | null,
  where: string,
  context: Proposing,
): Promise<{
  values: Map<string, { def: FieldDef; value: FieldValue; text: string }>;
  titles: Record<string, string>;
}> {
  const defs = librarianFields(type.fields);
  const values = new Map<string, { def: FieldDef; value: FieldValue; text: string }>();
  const titles: Record<string, string> = {};
  for (const [key, text] of Object.entries(written)) {
    const wanted = normalizeWords(key);
    const def =
      defs.find((one) => one.key === key.trim()) ??
      defs.find((one) => normalizeWords(one.label) === wanted);
    if (!def) {
      const keys = defs.map((one) => one.key).join(', ');
      context.problems.push(
        `${where} : champ inconnu « ${key} » pour le type « ${type.name} » (champs : ${keys || 'aucun'}).`,
      );
      continue;
    }
    if (def.kind === 'entry_ref') {
      const target = UUID.test(text.trim()) ? await context.base.store.getEntry(text.trim()) : null;
      if (!target || target.deleted_at !== null || target.id === self) {
        context.problems.push(`${where} : « ${def.label} » attend l'id d'une fiche existante.`);
        continue;
      }
      if (def.ref_type_id && target.type_id !== def.ref_type_id) {
        const wantedType = await context.base.type(def.ref_type_id);
        context.problems.push(
          `${where} : « ${def.label} » attend une fiche du type « ${wantedType?.name ?? '?'} ».`,
        );
        continue;
      }
      const title = entryTitle(target.title, target.system_kind, target.fields);
      titles[target.id] = title;
      values.set(def.key, { def, value: target.id, text: title });
      continue;
    }
    const value = fieldValueFromText(def, text);
    if (value === undefined) {
      context.problems.push(
        `${where} : valeur refusée pour « ${def.label} » (${expected(def)}) : « ${text} ».`,
      );
      continue;
    }
    values.set(def.key, { def, value, text: text.trim() });
  }
  return { values, titles };
}

/** What a field accepts, for Claude to write a better value. */
function expected(def: FieldDef): string {
  const options = def.options?.map((option) => option.label);
  if (options && options.length > 0) return `${def.kind} parmi ${options.join(', ')}`;
  if (def.min !== undefined && def.max !== undefined)
    return `${def.kind}, de ${def.min} à ${def.max}`;
  if (def.min !== undefined) return `${def.kind}, au moins ${def.min}`;
  if (def.max !== undefined) return `${def.kind}, au plus ${def.max}`;
  if (def.kind === 'date') return 'date, AAAA-MM-JJ';
  if (def.kind === 'rating20') return 'note sur 20';
  return def.kind;
}

function sameValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value) => b.includes(value));
  }
  return a === b;
}

async function checkCreate(
  operation: Extract<Operation, { op: 'create_entry' }>,
  number: number,
  context: Proposing,
): Promise<Checked | null> {
  const where = `Opération ${number} (create_entry)`;
  const type = (await context.base.types()).find((one) => one.id === operation.type_id.trim());
  if (!type || type.system_kind) {
    context.problems.push(
      `${where} : type inconnu « ${operation.type_id} ». Prends l'id d'un type de list_spaces (les séances passent par log_session).`,
    );
    return null;
  }
  let spaceId: string | null = null;
  if (operation.space_id) {
    spaceId = (await context.base.space(operation.space_id))?.id ?? null;
    if (!spaceId) {
      context.problems.push(`${where} : espace inconnu « ${operation.space_id} ».`);
      return null;
    }
  } else {
    const sessionSpace = context.session?.space_ids.find((one) => type.space_ids.includes(one));
    spaceId = sessionSpace ?? type.space_ids[0] ?? null;
    if (!spaceId) {
      context.problems.push(
        `${where} : précise space_id, le type « ${type.name} » ne sert dans aucun espace.`,
      );
      return null;
    }
  }

  const title = operation.title.replace(/\s+/g, ' ').trim();
  const titleKey = `${type.id}:${normalizeWords(title)}`;
  if (context.titles.has(titleKey)) {
    context.problems.push(`${where} : « ${title} » est déjà créée par une autre opération.`);
    return null;
  }
  const found = await context.base.store.searchAll(title, {
    spaceId: null,
    typeId: type.id,
    limit: 10,
  });
  const existing = found.find(
    (hit) =>
      isEntryHit(hit) &&
      hit.type_id === type.id &&
      normalizeWords(hit.title) === normalizeWords(title),
  );
  if (existing) {
    context.problems.push(
      `${where} : une fiche « ${existing.title} » existe déjà (id ${existing.entry_id}) : utilise update_entry.`,
    );
    return null;
  }
  context.titles.add(titleKey);

  const { values, titles } = await readValues(type, operation.fields ?? {}, null, where, context);
  const sources = readSources(operation.sources, values, where, context);
  const note = operation.note?.trim() ?? '';
  const noteDoc = note ? textToDoc(note) : null;
  const proposalId = context.deps.newId();
  context.created.set(number, { id: proposalId, title, type_name: type.name });
  const space = (await context.base.spaces()).find((one) => one.id === spaceId);
  return {
    proposal: {
      id: proposalId,
      op: 'create_entry',
      target_entry_id: null,
      payload: {
        type_id: type.id,
        space_ids: [spaceId],
        title,
        fields: payloadFields([...values], sources),
        ...(noteDoc ? { content: noteDoc, content_text: docToText(noteDoc) } : {}),
      },
      preview: {
        title,
        type_name: type.name,
        fields: [...values.values()].map(({ def }) => def),
        before: {},
        note: note ? shorten(note, 500) : null,
        ...(Object.keys(titles).length > 0 ? { titles } : {}),
      },
      reason: operation.reason?.trim() ?? '',
      quote: null,
    },
    line: `Créer la fiche « ${title} » (${type.name}) dans « ${space?.name ?? '?'} »${fieldsText([...values.values()], sources)}${note ? ', avec une note' : ''}`,
  };
}

async function checkUpdate(
  operation: Extract<Operation, { op: 'update_entry' }>,
  number: number,
  context: Proposing,
): Promise<Checked | null> {
  const where = `Opération ${number} (update_entry)`;
  const entry = UUID.test(operation.entry_id.trim())
    ? await context.base.store.getEntry(operation.entry_id.trim())
    : null;
  if (!entry || entry.deleted_at !== null) {
    context.problems.push(`${where} : fiche introuvable « ${operation.entry_id} ».`);
    return null;
  }
  const fields =
    entry.system_kind === 'skill'
      ? entry.type_fields.filter(
          (def) => def.key !== 'level_set_at' && def.key !== 'level_suggested',
        )
      : entry.type_fields;
  const { values, titles } = await readValues(
    { fields, name: entry.type_name },
    operation.fields,
    entry.id,
    where,
    context,
  );
  const changed = [...values].filter(
    ([key, { def, value }]) => !sameValue(readFieldValue(def, entry.fields[key]), value),
  );
  const sources = readSources(operation.sources, new Map(changed), where, context);
  if (changed.length === 0) {
    if (values.size > 0)
      context.problems.push(`${where} : ces valeurs sont déjà celles de la fiche.`);
    return null;
  }
  const before: Record<string, unknown> = {};
  for (const [key, { def }] of changed) {
    const current = readFieldValue(def, entry.fields[key]);
    if (current !== undefined) before[key] = current;
    if (def.kind === 'entry_ref' && typeof current === 'string' && !titles[current]) {
      const previous = await context.base.store.getEntry(current);
      if (previous)
        titles[current] = entryTitle(previous.title, previous.system_kind, previous.fields);
    }
  }
  const title = entryTitle(entry.title, entry.system_kind, entry.fields);
  return {
    proposal: {
      id: context.deps.newId(),
      op: 'update_entry',
      target_entry_id: entry.id,
      payload: { fields: payloadFields(changed, sources) },
      preview: {
        title,
        type_name: entry.type_name,
        fields: changed.map(([, { def }]) => def),
        before,
        note: null,
        ...(Object.keys(titles).length > 0 ? { titles } : {}),
      },
      reason: operation.reason?.trim() ?? '',
      quote: null,
    },
    line: `Modifier « ${title} »${fieldsText(
      changed.map(([, value]) => value),
      sources,
    )}`,
  };
}

/** One end of a link: an entry, or "new:N", the entry an earlier create_entry makes. */
async function linkEnd(
  value: string,
  where: string,
  context: Proposing,
): Promise<{ ref: { entry_id: string } | { proposal_id: string }; title: string } | null> {
  const created = /^new:(\d+)$/i.exec(value.trim());
  if (created) {
    const made = context.created.get(Number(created[1]));
    if (!made) {
      context.problems.push(`${where} : « ${value} » ne désigne pas un create_entry placé avant.`);
      return null;
    }
    return { ref: { proposal_id: made.id }, title: made.title };
  }
  const entry = UUID.test(value.trim()) ? await context.base.store.getEntry(value.trim()) : null;
  if (!entry || entry.deleted_at !== null) {
    context.problems.push(`${where} : fiche introuvable « ${value} ».`);
    return null;
  }
  return {
    ref: { entry_id: entry.id },
    title: entryTitle(entry.title, entry.system_kind, entry.fields),
  };
}

async function checkLink(
  operation: Extract<Operation, { op: 'link' }>,
  number: number,
  context: Proposing,
): Promise<Checked | null> {
  const where = `Opération ${number} (link)`;
  const from = await linkEnd(operation.from_id, where, context);
  const to = await linkEnd(operation.to_id, where, context);
  if (!from || !to) return null;
  if (JSON.stringify(from.ref) === JSON.stringify(to.ref)) {
    context.problems.push(`${where} : une fiche ne peut pas être reliée à elle-même.`);
    return null;
  }
  const words = operation.kind === 'mentions' ? 'mentionne' : 'liée à';
  return {
    proposal: {
      id: context.deps.newId(),
      op: 'link',
      target_entry_id: 'entry_id' in to.ref ? to.ref.entry_id : null,
      payload: { from: from.ref, to: to.ref, kind: operation.kind },
      preview: emptyPreview(`${from.title} → ${to.title}`),
      reason: operation.reason?.trim() ?? '',
      quote: null,
    },
    line: `Relier « ${from.title} » (${words}) « ${to.title} »`,
  };
}

function emptyPreview(title: string, note: string | null = null): ProposalPreview {
  return { title, type_name: null, fields: [], before: {}, note };
}

async function skillOf(
  value: string,
  where: string,
  context: Proposing,
): Promise<StoredEntry | null> {
  const entry = UUID.test(value.trim()) ? await context.base.store.getEntry(value.trim()) : null;
  if (!entry || entry.deleted_at !== null || entry.system_kind !== 'skill') {
    context.problems.push(`${where} : compétence introuvable « ${value} » (voir get_skill_tree).`);
    return null;
  }
  return entry;
}

async function checkEvidence(
  operation: Extract<Operation, { op: 'add_evidence' }>,
  number: number,
  context: Proposing,
): Promise<Checked | null> {
  const where = `Opération ${number} (add_evidence)`;
  if (!context.session) {
    context.problems.push(`${where} : une preuve part d'une séance : donne session_id.`);
    return null;
  }
  const skill = await skillOf(operation.skill_id, where, context);
  if (!skill) return null;
  const note = operation.note?.replace(/\s+/g, ' ').trim() || null;
  return {
    proposal: {
      id: context.deps.newId(),
      op: 'add_evidence',
      target_entry_id: skill.id,
      payload: { skill_id: skill.id, note },
      preview: emptyPreview(skill.title, note),
      reason: operation.reason?.trim() ?? '',
      quote: null,
    },
    line: `Compter la séance comme preuve de « ${skill.title} »${note ? ` (${note})` : ''}`,
  };
}

async function checkItem(
  operation: Extract<Operation, { op: 'check_item' }>,
  number: number,
  context: Proposing,
): Promise<Checked | null> {
  const where = `Opération ${number} (check_item)`;
  const item = UUID.test(operation.item_id.trim())
    ? await context.base.store.getSkillItem(operation.item_id.trim())
    : null;
  if (!item) {
    context.problems.push(
      `${where} : chose à savoir introuvable « ${operation.item_id} » (voir get_skill).`,
    );
    return null;
  }
  if (item.done) {
    context.problems.push(`${where} : « ${item.label} » est déjà cochée.`);
    return null;
  }
  const skill = await skillOf(item.skill_id, where, context);
  if (!skill) return null;
  return {
    proposal: {
      id: context.deps.newId(),
      op: 'check_item',
      target_entry_id: skill.id,
      payload: { item_id: item.id, skill_id: skill.id },
      preview: { ...emptyPreview(skill.title), item: item.label },
      reason: operation.reason?.trim() ?? '',
      quote: null,
    },
    line: `Cocher « ${item.label} » dans « ${skill.title} »`,
  };
}

async function proposeChanges(
  args: z.infer<(typeof inputs)['propose_changes']>,
  base: Base,
  deps: McpDeps,
): Promise<Record<string, unknown>> {
  let session: StoredEntry | null = null;
  if (args.session_id) {
    const entry = await entryOf(base, args.session_id);
    if (entry.system_kind !== 'session') {
      throw new Refused([`session_id ne désigne pas une séance : « ${entry.title} ».`]);
    }
    session = entry;
  }
  const context: Proposing = {
    base,
    deps,
    session,
    created: new Map(),
    titles: new Set(),
    problems: [],
  };
  const checked: Checked[] = [];
  for (const [index, operation] of args.operations.entries()) {
    const number = index + 1;
    let one: Checked | null;
    switch (operation.op) {
      case 'create_entry':
        one = await checkCreate(operation, number, context);
        break;
      case 'update_entry':
        one = await checkUpdate(operation, number, context);
        break;
      case 'link':
        one = await checkLink(operation, number, context);
        break;
      case 'add_evidence':
        one = await checkEvidence(operation, number, context);
        break;
      case 'check_item':
        one = await checkItem(operation, number, context);
        break;
    }
    if (one) checked.push(one);
  }
  if (context.problems.length > 0) {
    throw new Refused([
      "Rien n'a été proposé. Corrige ces opérations puis rappelle propose_changes :",
      ...context.problems,
    ]);
  }
  if (checked.length === 0) throw new Refused(['Aucun changement à proposer.']);

  const ids = await deps.store.storeMcpProposals(
    checked.map(({ proposal }) => proposal),
    session?.id ?? null,
  );
  const proposals = checked.map(({ line }, index) => ({ id: ids[index] ?? '', summary: line }));
  return {
    proposals,
    summary: proposals.map(({ summary }, index) => `${index + 1}. ${summary}`).join('\n'),
    next: "Rien n'est encore appliqué. Montre ce résumé à l'utilisateur ; s'il est d'accord (avec tout ou une partie), appelle apply_proposals avec les ids acceptés.",
  };
}

async function applyProposals(ids: string[], base: Base): Promise<Record<string, unknown>> {
  const wrong = ids.filter((one) => !UUID.test(one.trim()));
  if (wrong.length > 0) throw new Refused([`Ids invalides : ${wrong.join(', ')}.`]);
  const applied = await base.store.applyMcpProposals([...new Set(ids.map((one) => one.trim()))]);
  return {
    results: applied.map((one) => {
      const entryId = typeof one.result?.entry_id === 'string' ? one.result.entry_id : null;
      return {
        id: one.id,
        op: one.op,
        status: one.status === 'applied' ? 'appliquée' : 'sans effet',
        ...(entryId ? { entry_id: entryId, url: base.entryUrl(entryId) } : {}),
      };
    }),
  };
}
