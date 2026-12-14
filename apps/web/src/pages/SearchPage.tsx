import { Link, useSearchParams } from 'react-router';
import { FileText } from 'lucide-react';
import { LoadError, PageTitle, SpaceDot, TypeIcon } from '@/components/common';
import { NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useSearch, useSpaces, useTypes } from '@/data/queries';
import { useSettled } from '@/lib/useSettled';
import { resultFile, resultKey, resultPath, resultTitle, searchableTypes } from '@/search/describe';
import { Highlighted } from '@/search/Highlighted';
import { searchText } from '@/texts/app';

const PAGE_LIMIT = 50;
const SEARCH_DELAY_MS = 200;

/**
 * The search screen (spec 10.5): every entry and session holding the words typed, best first,
 * with the passage that holds them. What is searched stays in the address: back from an entry,
 * the results are there again.
 */
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const spaceId = params.get('espace') ?? '';
  const typeId = params.get('type') ?? '';
  const typed = query.replace(/\s+/g, ' ').trim();
  const settled = useSettled(typed, SEARCH_DELAY_MS);
  const spaces = useSpaces().data ?? [];
  const types = useTypes().data ?? [];
  const found = useSearch(settled, {
    limit: PAGE_LIMIT,
    ...(spaceId && { spaceId }),
    ...(typeId && { typeId }),
  });
  const results = found.data ?? [];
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

  return (
    <>
      <PageTitle>{searchText.title}</PageTitle>

      <div className="flex flex-col gap-4">
        <Input
          type="search"
          aria-label={searchText.label}
          placeholder={searchText.placeholder}
          autoFocus
          autoComplete="off"
          value={query}
          onChange={(event) => update('q', event.target.value)}
        />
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
        <p className="text-muted-foreground">{searchText.hint}</p>
      ) : found.isError ? (
        <LoadError error={found.error} onRetry={() => void found.refetch()} />
      ) : !found.isSuccess ? (
        <p role="status" className="text-muted-foreground">
          {searchText.searching}
        </p>
      ) : results.length === 0 ? (
        <p role="status" className="text-muted-foreground">
          {filtered ? searchText.noResultFiltered(settled) : searchText.noResult(settled)}
        </p>
      ) : (
        <section aria-label={searchText.results} className="flex flex-col gap-3">
          <p role="status" className="text-sm font-extrabold text-muted-foreground">
            {searchText.count(results.length)}
          </p>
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
          {results.length === PAGE_LIMIT && (
            <p className="text-sm text-muted-foreground">{searchText.capped(PAGE_LIMIT)}</p>
          )}
        </section>
      )}
    </>
  );
}
