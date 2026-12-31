import { Link, useSearchParams } from 'react-router';
import { FileText, Sparkles } from 'lucide-react';
import type { EntryType, MeaningHit, Space } from '@damdipedia/shared';
import { LoadError, PageTitle, SpaceDot, TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useMeaningSearch, useSearch, useSpaces, useTypes } from '@/data/queries';
import type { SearchResult } from '@/data/repo';
import { useSettled } from '@/lib/useSettled';
import { useOnline } from '@/pwa/online';
import {
  resultFile,
  resultKey,
  resultPath,
  resultTitle,
  searchableTypes,
  speaksToAi,
  waitsForNetwork,
} from '@/search/describe';
import { Highlighted } from '@/search/Highlighted';
import { MemoryAnswer } from '@/search/MemoryAnswer';
import { usePageAsk } from '@/search/page-ask';
import { searchText } from '@/texts/app';
import { memoryText } from '@/texts/memory';

const PAGE_LIMIT = 50;
const SEARCH_DELAY_MS = 200;
/** The search by meaning asks Gemini: once typing has really paused. */
const MEANING_DELAY_MS = 700;

/** An entry found by its meaning, shown as an entry found by its words. */
function fromMeaning(hit: MeaningHit): SearchResult {
  return {
    ...hit,
    rank: hit.similarity,
    updated_at: '',
    file_id: null,
    file_name: null,
    file_kind: null,
    page: null,
    transcript_id: null,
    start_s: null,
  };
}

/**
 * The search screen (spec 10.5): every entry and session holding the words typed, best first,
 * with the passage that holds them; then the entries that speak of it with other words (step 11).
 * What is searched stays in the address: back from an entry, the results are there again. What is
 * typed can also be asked to the Memory (spec 6.3): on a phone, there is no Ctrl+K.
 */
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const spaceId = params.get('espace') ?? '';
  const typeId = params.get('type') ?? '';
  const typed = query.replace(/\s+/g, ' ').trim();
  const settled = useSettled(typed, SEARCH_DELAY_MS);
  const paused = useSettled(typed, MEANING_DELAY_MS);
  const online = useOnline();
  const memory = usePageAsk(typed);
  const { answer } = memory;
  const spaces = useSpaces().data ?? [];
  const types = useTypes().data ?? [];
  const options = {
    limit: PAGE_LIMIT,
    ...(spaceId && { spaceId }),
    ...(typeId && { typeId }),
  };
  const found = useSearch(settled, options);
  // Asked once typing pauses, and only for what is typed now: an earlier answer is not shown.
  const meaningAsked = online && paused === typed && !answer;
  const meaning = useMeaningSearch(paused, options, meaningAsked);
  const results = found.data ?? [];
  // What the words found already is not shown twice.
  const shown = new Set(results.map((result) => result.entry_id));
  const close = (meaningAsked ? (meaning.data ?? []) : [])
    .filter((hit) => !shown.has(hit.entry_id))
    .map(fromMeaning);
  const meaningPending = online && typed !== '' && (!meaningAsked || meaning.isPending);
  const filtered = spaceId !== '' || typeId !== '';

  function update(key: string, value: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === '') next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  }

  if (answer) {
    return (
      <>
        <PageTitle>{memoryText.title}</PageTitle>
        <MemoryAnswer
          state={answer}
          onWiden={() => memory.ask('base_general')}
          onRetry={() => memory.ask(answer.mode)}
          onBack={memory.back}
        />
      </>
    );
  }

  const canAsk = online && typed !== '';
  // A question or a request: Enter asks it, as in the palette.
  const askFirst = canAsk && speaksToAi(typed);

  return (
    <>
      <PageTitle>{searchText.title}</PageTitle>

      <div className="flex flex-col gap-4">
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (askFirst) memory.ask('base');
          }}
        >
          <Input
            type="search"
            aria-label={searchText.label}
            placeholder={searchText.placeholder}
            autoFocus
            autoComplete="off"
            enterKeyHint={askFirst ? 'send' : 'search'}
            value={query}
            onChange={(event) => update('q', event.target.value)}
          />
          {canAsk && (
            <Button
              variant={askFirst ? 'primary' : 'outline'}
              onClick={() => memory.ask('base')}
              className="sm:self-start"
            >
              <Sparkles aria-hidden="true" className="size-5" />
              {memoryText.title}
            </Button>
          )}
        </form>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-2">
            <span className="font-extrabold">{searchText.space}</span>
            <NativeSelect
              value={spaceId}
              onChange={(event) => update('espace', event.target.value)}
            >
              <option value="">{searchText.allSpaces}</option>
              {spaces.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex flex-col gap-2">
            <span className="font-extrabold">{searchText.type}</span>
            <NativeSelect value={typeId} onChange={(event) => update('type', event.target.value)}>
              <option value="">{searchText.allTypes}</option>
              {searchableTypes(types).map((type) => (
                <option key={type.id} value={type.id}>
                  {type.name}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
      </div>

      {typed === '' ? (
        <p className="text-muted-foreground">
          {searchText.hint} <span className="pointer-coarse:hidden">{searchText.shortcut}</span>
        </p>
      ) : found.isError ? (
        <LoadError error={found.error} onRetry={() => void found.refetch()} />
      ) : waitsForNetwork(found) || !found.isSuccess ? (
        <p role="status" className="text-muted-foreground">
          {waitsForNetwork(found) ? searchText.offline : searchText.searching}
        </p>
      ) : (
        <>
          {results.length > 0 ? (
            <section aria-label={searchText.results} className="flex flex-col gap-3">
              <p role="status" className="text-sm font-extrabold text-muted-foreground">
                {searchText.count(results.length)}
              </p>
              <ResultList results={results} types={types} spaces={spaces} />
              {results.length === PAGE_LIMIT && (
                <p className="text-sm text-muted-foreground">{searchText.capped(PAGE_LIMIT)}</p>
              )}
            </section>
          ) : (
            !meaningPending &&
            close.length === 0 && (
              <p role="status" className="text-muted-foreground">
                {filtered ? searchText.noResultFiltered(settled) : searchText.noResult(settled)}
              </p>
            )
          )}
          {close.length > 0 && (
            <section aria-label={searchText.meaning} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="font-extrabold">{searchText.meaning}</h2>
                <p className="text-sm text-muted-foreground">{searchText.meaningIntro}</p>
              </div>
              <ResultList results={close} types={types} spaces={spaces} />
            </section>
          )}
          {meaningPending && (
            <p role="status" className="text-sm text-muted-foreground">
              {searchText.meaningSearching}
            </p>
          )}
        </>
      )}
    </>
  );
}

function ResultList({
  results,
  types,
  spaces,
}: {
  results: SearchResult[];
  types: EntryType[];
  spaces: Space[];
}) {
  return (
    <ul className="flex flex-col gap-2">
      {results.map((result) => {
        const type = types.find((candidate) => candidate.id === result.type_id);
        const where = spaces.filter((space) => result.space_ids.includes(space.id));
        const file = resultFile(result);
        return (
          <li key={resultKey(result)}>
            <Link
              to={resultPath(result)}
              className="flex flex-col gap-1.5 rounded-xl border-2 border-border-strong px-4 py-3 hover:border-primary hover:bg-accent"
            >
              <span className="flex items-center gap-3">
                <TypeIcon
                  icon={type?.icon ?? null}
                  className="size-5 shrink-0 text-sidebar-foreground"
                />
                <span className="min-w-0 flex-1 font-extrabold break-words">
                  {resultTitle(result, type)}
                </span>
                {type && <span className="text-sm text-muted-foreground">{type.name}</span>}
              </span>
              {file && (
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-sidebar-foreground">
                  <FileText aria-hidden="true" className="size-4 shrink-0" />
                  <span className="break-words">{file}</span>
                </span>
              )}
              {result.excerpt.trim() !== '' && (
                <span className="line-clamp-2 text-muted-foreground">
                  <Highlighted text={result.excerpt} />
                </span>
              )}
              {where.length > 0 && (
                <span className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  {where.map((space) => (
                    <span key={space.id} className="flex items-center gap-1.5">
                      <SpaceDot color={space.color} size={8} />
                      {space.name}
                    </span>
                  ))}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
