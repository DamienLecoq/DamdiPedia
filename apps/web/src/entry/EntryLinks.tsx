import type { EntryType } from '@damdipedia/shared';
import { Plus, X } from 'lucide-react';
import { Link } from 'react-router';
import { LoadError, Problem, TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useEntryLinks, useRemoveLink } from '@/data/queries';
import type { EntryLink } from '@/data/repo';
import { formatCalendarDay } from '@/lib/dates';
import { common } from '@/texts/common';
import { linksText } from '@/texts/entries';
import { describeError } from '@/texts/errors';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Group = keyof typeof linksText.groups;

/** The order of the groups: what the entry belongs to first, the sessions last. */
const GROUPS: readonly Group[] = [
  'part_of',
  'contains',
  'prerequisite_of',
  'requires',
  'related_to',
  'mentions',
  'mentioned_in',
  'sessions',
  'evidence_for',
  'evidence',
];

/** Where a link goes, read from the entry: "part of X", or "contains Y" the other way. */
function groupOf(link: EntryLink, other: EntryType | undefined): Group {
  if (other?.system_kind === 'session' && !link.outgoing) return 'sessions';
  switch (link.kind) {
    case 'part_of':
      return link.outgoing ? 'part_of' : 'contains';
    case 'prerequisite_of':
      return link.outgoing ? 'prerequisite_of' : 'requires';
    case 'evidence_for':
      return link.outgoing ? 'evidence_for' : 'evidence';
    case 'mentions':
      return link.outgoing ? 'mentions' : 'mentioned_in';
    default:
      return 'related_to';
  }
}

function sessionDate(link: EntryLink): string | null {
  const date = link.fields.date;
  return typeof date === 'string' && DAY.test(date) ? date : null;
}

/** What a link shows of the other end: a session by its day and its first words. */
function describe(link: EntryLink, type: EntryType | undefined) {
  if (type?.system_kind === 'session') {
    const date = sessionDate(link);
    return {
      title: date ? linksText.session(formatCalendarDay(date)) : linksText.sessionUndated,
      detail: link.excerpt.replace(/\s+/g, ' ').trim(),
    };
  }
  return { title: link.title || common.untitled, detail: type?.name ?? '' };
}

/**
 * The links of an entry, both ways (spec 5 and 7), folded and grouped by kind: what it is part
 * of, what it contains, its prerequisites, the entries it mentions, the sessions about it... A
 * link can be removed, the entries stay; a link made by an @ mention goes with the mention, one
 * made by a link field with the field's value.
 */
export function EntryLinks({
  entryId,
  types,
  mentioned,
  fieldLinks = new Map(),
  open,
  onOpenChange,
  onAdd,
}: {
  entryId: string;
  types: EntryType[];
  /** The entries the content mentions now. */
  mentioned: readonly string[];
  /** The entries its link fields point to now, with the label of the field. */
  fieldLinks?: ReadonlyMap<string, string>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: () => void;
}) {
  const links = useEntryLinks(entryId);
  const remove = useRemoveLink();

  if (links.isError) return <LoadError error={links.error} onRetry={() => void links.refetch()} />;
  if (!links.data || links.data.length === 0) return null;

  const typeOf = (link: EntryLink) => types.find((candidate) => candidate.id === link.type_id);
  const grouped = new Map<Group, EntryLink[]>();
  for (const link of links.data) {
    const group = groupOf(link, typeOf(link));
    grouped.set(group, [...(grouped.get(group) ?? []), link]);
  }
  // The latest sessions first, like the journal.
  grouped
    .get('sessions')
    ?.sort((a, b) => (sessionDate(b) ?? '').localeCompare(sessionDate(a) ?? ''));

  return (
    <details
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
      className="rounded-2xl border-2 border-border bg-card px-6 py-4"
    >
      <summary className="cursor-pointer font-extrabold text-sidebar-foreground">
        {linksText.section(links.data.length)}
      </summary>
      <div className="mt-3 flex flex-col gap-4">
        {GROUPS.filter((group) => grouped.has(group)).map((group) => (
          <section key={group} aria-labelledby={`links-${group}`} className="flex flex-col gap-1">
            <h3
              id={`links-${group}`}
              className="px-2 text-xs font-extrabold tracking-[0.8px] text-muted-foreground uppercase"
            >
              {linksText.groups[group]}
            </h3>
            <ul className="flex flex-col gap-1">
              {grouped.get(group)?.map((link) => {
                const type = typeOf(link);
                const { title, detail } = describe(link, type);
                const pointed = link.kind === 'mentions' && link.outgoing;
                const inText = pointed && mentioned.includes(link.entry_id);
                const field = pointed ? fieldLinks.get(link.entry_id) : undefined;
                const note = [
                  detail,
                  inText ? linksText.inText : '',
                  field ? linksText.inField(field) : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                // A mention goes with the text that holds it, this one or the other entry's; a
                // field's link with the field's value.
                const removable = !inText && !field && group !== 'mentioned_in';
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
                        {note && (
                          <span className="line-clamp-2 text-sm text-muted-foreground">{note}</span>
                        )}
                      </span>
                    </Link>
                    {removable && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={linksText.removeLink(title)}
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(link.relation_id)}
                      >
                        <X aria-hidden="true" className="size-5" />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <Button variant="ghost" className="self-start" onClick={onAdd}>
          <Plus aria-hidden="true" className="size-5" />
          {linksText.add}
        </Button>
      </div>
      {remove.isError && <Problem>{describeError(remove.error)}</Problem>}
    </details>
  );
}
