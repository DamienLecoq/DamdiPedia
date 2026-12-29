import {
  CAPTURE_PHOTOS_READ,
  librarianAnswerSchema,
  normalizeWords,
  type AiProvider,
  type GenerateStructuredResult,
  type LibrarianFileRequest,
  type LibrarianFileResponse,
} from '@damdipedia/shared';
import { logUsage } from '../usage';
import { checkAnswer } from './check';
import { buildLibrarianPrompt, ITEMS_PER_SKILL, type LibrarianContext } from './context';
import { summarizePages, type FetchPage } from './pages';
import type { ContextEntry, EntryRow, LibrarianStore, StoredCapture } from './store';

/**
 * Files a capture with the AI (spec 6.1 and 8.5): read what the text may talk about, ask the AI,
 * check its answer, then file the session and store the proposals in one transaction.
 */

/** Entries found by a full-text search on the words of the capture. */
const SEARCH_LIMIT = 12;
/** Plus the entries changed last: what the user works on now. */
const RECENT_LIMIT = 8;
/** At most this many entries in the context, to keep it short (spec 8.1, "Économie de quota"). */
const CONTEXT_LIMIT = 20;
/** Plus the entries that a link to an entry (entry_ref) of the user's types may point to. */
const TARGETS_LIMIT = 30;
/** Skills given, with their things to know not checked yet (spec 8.5). */
const SKILLS_LIMIT = 30;
/** Titles of new entries looked up, to change an entry that exists instead of creating it twice. */
const TITLE_LOOKUPS = 5;

export type LibrarianErrorCode = 'not_found' | 'capture_filed' | 'needs_a_space' | 'bad_answer';

export class LibrarianError extends Error {
  readonly code: LibrarianErrorCode;

  constructor(code: LibrarianErrorCode) {
    super(code);
    this.name = 'LibrarianError';
    this.code = code;
  }
}

export interface FileDeps {
  ai: AiProvider;
  store: LibrarianStore;
  /** The configured model, logged when the call fails before answering. */
  model: string;
  newId: () => string;
  /** Reads the pages of the text's links (plan, line 54); without it, they are not read. */
  fetchPage?: FetchPage;
}

async function withSpaces(store: LibrarianStore, rows: EntryRow[]): Promise<ContextEntry[]> {
  const spaces = await store.entrySpaces(rows.map((row) => row.id));
  return rows.map((row) => ({ ...row, space_ids: spaces.get(row.id) ?? [] }));
}

function unique(rows: EntryRow[], known: ReadonlySet<string> = new Set()): EntryRow[] {
  const seen = new Set(known);
  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

export async function loadContext(
  store: LibrarianStore,
  capture: StoredCapture,
  request: LibrarianFileRequest,
): Promise<LibrarianContext> {
  const [spaces, types, found, recent, profile, skills, sessionTypes] = await Promise.all([
    store.listSpaces(),
    store.listTypes(),
    // A capture of photos only has no words to search.
    capture.raw_text.trim() === ''
      ? Promise.resolve([])
      : store.searchEntries(capture.raw_text, { limit: SEARCH_LIMIT, any: true }),
    store.recentEntries(RECENT_LIMIT),
    store.getProfile(),
    store.listSkills(SKILLS_LIMIT, ITEMS_PER_SKILL),
    store.sessionTypes(),
  ]);
  if (spaces.length === 0) throw new LibrarianError('needs_a_space');

  const typeIds = new Set(types.map((type) => type.id));
  const nearby = unique([...found, ...recent])
    .filter((row) => typeIds.has(row.type_id))
    .slice(0, CONTEXT_LIMIT);
  // "Tears of the Kingdom" → its series: the entries a link may point to, even if the text does
  // not name them.
  const targetTypes = [
    ...new Set(
      types.flatMap((type) =>
        type.fields.flatMap((def) =>
          def.kind === 'entry_ref' && def.ref_type_id && typeIds.has(def.ref_type_id)
            ? [def.ref_type_id]
            : [],
        ),
      ),
    ),
  ];
  const targets = await store.entriesOfTypes(targetTypes, TARGETS_LIMIT);
  const rows = [...nearby, ...unique(targets, new Set(nearby.map((row) => row.id)))];
  const hint = request.space_hint ?? null;
  return {
    rawText: capture.raw_text,
    now: request.now,
    spaces,
    types,
    entries: await withSpaces(store, rows),
    skills,
    spaceHint: hint && spaces.some((space) => space.id === hint) ? hint : null,
    profile,
    sessionTypes,
  };
}

export async function fileCaptureWithAi(
  deps: FileDeps,
  request: LibrarianFileRequest,
): Promise<LibrarianFileResponse> {
  const { store } = deps;
  const capture = await store.getCapture(request.capture_id);
  if (!capture) throw new LibrarianError('not_found');
  if (capture.status !== 'new') throw new LibrarianError('capture_filed');

  const [loaded, pages, attachments] = await Promise.all([
    loadContext(store, capture, request),
    deps.fetchPage ? summarizePages(capture.raw_text, deps.fetchPage) : Promise.resolve([]),
    // The photos are read with the text (step 12); of the other files, only their names.
    store.captureAttachments(capture.id, CAPTURE_PHOTOS_READ),
  ]);
  const context: LibrarianContext = {
    ...loaded,
    pages,
    photos: attachments.photos.length,
    otherFiles: attachments.others,
  };
  const { system, prompt, refs, schema } = buildLibrarianPrompt(context);

  let result: GenerateStructuredResult;
  try {
    result = await deps.ai.generateStructured({
      system,
      prompt,
      schema,
      ...(attachments.photos.length > 0 ? { images: attachments.photos } : {}),
    });
  } catch (error) {
    await logUsage(store, {
      feature: 'librarian',
      model: deps.model,
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
    throw error;
  }
  const parsed = librarianAnswerSchema.safeParse(result.data);
  await logUsage(store, {
    feature: 'librarian',
    model: result.model,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    ok: parsed.success,
  });
  if (!parsed.success) throw new LibrarianError('bad_answer');
  const answer = parsed.data;

  // An entry the AI wants to create may exist without having been in the context.
  const titles = [
    ...new Set(
      answer.operations
        .filter((operation) => operation.op === 'create_entry')
        .map((operation) => operation.title?.trim() ?? '')
        .filter((title) => title !== ''),
    ),
  ].slice(0, TITLE_LOOKUPS);
  const found = await Promise.all(
    titles.map((title) => store.searchEntries(title, { limit: 5, any: false })),
  );
  const known = new Set(context.entries.map((entry) => entry.id));
  // An app without a type yet: its type is not proposed again if the user refused it.
  const app = answer.app?.name.trim() ?? '';
  const newApp =
    app !== '' &&
    !(context.sessionTypes ?? []).some(
      (type) => type.app !== null && normalizeWords(type.app) === normalizeWords(app),
    );
  const [moreEntries, refusedFields, refusedApps] = await Promise.all([
    withSpaces(store, unique(found.flat(), known)),
    answer.new_fields.length > 0 ? store.refusedFields() : Promise.resolve([]),
    newApp ? store.refusedApps() : Promise.resolve([]),
  ]);

  let checked;
  try {
    checked = checkAnswer({
      answer,
      context,
      refs,
      moreEntries,
      refusedFields,
      refusedApps,
      newId: deps.newId,
    });
  } catch {
    throw new LibrarianError('bad_answer');
  }

  const filed = await store.fileWithAi({
    captureId: capture.id,
    rawText: capture.raw_text,
    session: checked.session,
    proposals: checked.proposals,
  });
  return {
    session_id: filed.sessionId,
    space_id: checked.session.space_id,
    proposals: checked.proposals.length,
    pending: filed.pending,
  };
}
