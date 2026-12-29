import { formatDuration, type EntryType } from '@damdipedia/shared';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Problem, TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useEntryLinks, useRemoveLink } from '@/data/queries';
import { formatCalendarDay } from '@/lib/dates';
import { entrySessionsText, linksText } from '@/texts/entries';
import { describeError } from '@/texts/errors';
import { byLinkedSessionDay, isSessionLink, linkedSessionDay } from './session-links';

/** How many sessions an entry shows at first: the latest. */
const SHOWN = 5;

/**
 * The sessions that tell about an entry (plan, line 55): in a section of their own, open, the
 * latest first, rather than folded in its links. A link can be removed, the session stays; a
 * mention in the entry's text goes with the text, a link field's link with the field's value.
 */
export function EntrySessions({
  entryId,
  types,
  mentioned,
  fieldLinks = new Map(),
}: {
  entryId: string;
  types: EntryType[];
  /** The entries the content mentions now. */
  mentioned: readonly string[];
  /** The entries its link fields point to now, with the label of the field. */
  fieldLinks?: ReadonlyMap<string, string>;
}) {
  const links = useEntryLinks(entryId);
  const remove = useRemoveLink();
  const [all, setAll] = useState(false);

  // A failed load is told once, by the links section below.
  const sessions = (links.data ?? [])
    .filter((link) => isSessionLink(link, types))
    .sort(byLinkedSessionDay);
  if (sessions.length === 0) return null;
  const shown = all ? sessions : sessions.slice(0, SHOWN);

  return (
    <section
      aria-labelledby="entry-sessions"
      className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-card px-6 py-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="entry-sessions" className="font-extrabold text-sidebar-foreground">
          {entrySessionsText.section(sessions.length)}
        </h2>
        <p className="text-sm text-muted-foreground">{entrySessionsText.intro}</p>
      </div>
      <ul className="flex flex-col gap-1">
        {shown.map((link) => {
          const type = types.find((candidate) => candidate.id === link.type_id);
          const day = linkedSessionDay(link);
          const title = day ? linksText.session(formatCalendarDay(day)) : linksText.sessionUndated;
          const duration = link.fields.duration_min;
          const pointed = link.kind === 'mentions' && link.outgoing;
          const inText = pointed && mentioned.includes(link.entry_id);
          const field = pointed ? fieldLinks.get(link.entry_id) : undefined;
          const note = [
            typeof duration === 'number' ? formatDuration(duration) : '',
            link.excerpt.replace(/\s+/g, ' ').trim(),
            inText ? linksText.inText : '',
            field ? linksText.inField(field) : '',
          ]
            .filter(Boolean)
            .join(' · ');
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
              {!inText && !field && (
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
      {!all && sessions.length > SHOWN && (
        <Button variant="ghost" className="self-start" onClick={() => setAll(true)}>
          {entrySessionsText.more(sessions.length - SHOWN)}
        </Button>
      )}
      {remove.isError && <Problem>{describeError(remove.error)}</Problem>}
    </section>
  );
}
