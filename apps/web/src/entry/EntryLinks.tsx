import type { EntryType } from '@damdipedia/shared';
import { X } from 'lucide-react';
import { Link } from 'react-router';
import { LoadError, Problem, TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useEntryLinks, useRemoveLink } from '@/data/queries';
import type { EntryLink } from '@/data/repo';
import { formatCalendarDay } from '@/lib/dates';
import { common } from '@/texts/common';
import { entryAiText } from '@/texts/entries';
import { describeError } from '@/texts/errors';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What a link shows of the other end: a session by its day and its first words. */
function describe(link: EntryLink, type: EntryType | undefined) {
  if (type?.system_kind === 'session') {
    const date = link.fields.date;
    return {
      title:
        typeof date === 'string' && DAY.test(date)
          ? entryAiText.session(formatCalendarDay(date))
          : entryAiText.sessionUndated,
      detail: link.excerpt.replace(/\s+/g, ' ').trim(),
    };
  }
  return { title: link.title || common.untitled, detail: type?.name ?? '' };
}

/**
 * The links of an entry, both ways (spec 7), folded: the sessions that mention it, the entries
 * it is related to. A link can be removed; the entries stay.
 */
export function EntryLinks({ entryId, types }: { entryId: string; types: EntryType[] }) {
  const links = useEntryLinks(entryId);
  const remove = useRemoveLink();

  if (links.isError) return <LoadError error={links.error} onRetry={() => void links.refetch()} />;
  if (!links.data || links.data.length === 0) return null;

  return (
    <details className="rounded-2xl border-2 border-border bg-card px-6 py-4">
      <summary className="cursor-pointer font-extrabold text-sidebar-foreground">
        {entryAiText.links(links.data.length)}
      </summary>
      <ul className="mt-3 flex flex-col gap-1">
        {links.data.map((link) => {
          const type = types.find((candidate) => candidate.id === link.type_id);
          const { title, detail } = describe(link, type);
          return (
            <li key={link.relation_id} className="flex items-start gap-2">
              <Link
                to={`/fiches/${link.entry_id}`}
                className="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-xl px-2 py-2 hover:bg-secondary"
              >
                <TypeIcon
                  icon={type?.icon ?? null}
                  className="mt-0.5 size-[18px] shrink-0 text-muted-foreground"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="font-bold break-words">{title}</span>
                  {detail && (
                    <span className="line-clamp-2 text-sm text-muted-foreground">{detail}</span>
                  )}
                </span>
              </Link>
              <Button
                variant="ghost"
                size="icon"
                aria-label={entryAiText.removeLink(title)}
                disabled={remove.isPending}
                onClick={() => remove.mutate(link.relation_id)}
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </li>
          );
        })}
      </ul>
      {remove.isError && <Problem>{describeError(remove.error)}</Problem>}
    </details>
  );
}
