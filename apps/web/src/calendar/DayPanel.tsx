import {
  advanceCount,
  DAY_NOTE_MAX,
  DAY_RATINGS,
  formatDuration,
  LEVEL_NAMES,
  type Day,
  type DayEntry,
  type DayNotePatch,
  type DayProgress,
  type DayRating as Rating,
  type EntryType,
  type Space,
} from '@damdipedia/shared';
import { Star, XIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { SpaceDot, TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-controls';
import { useFileLinks } from '@/data/queries';
import { formatFullDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useOnline } from '@/pwa/online';
import { SessionCard } from '@/sessions/SessionCard';
import { calendarText } from '@/texts/calendar';
import { common } from '@/texts/common';
import { keepDay, useKeptDays, useSendingFailed } from './kept-days';

/** An import may add a hundred entries in a day: the first ones show, the others on demand. */
const ADDED_SHOWN = 5;

/**
 * What a day held (step 14), its recap: what the user says of it, its sessions, what moved forward
 * and the entries added. Facts, with nothing said of what is missing (P2).
 */
export function DayPanel({
  at,
  future,
  userId,
  types,
  spaces,
}: {
  at: Day;
  /** Not there yet: no mark to give. */
  future: boolean;
  userId: string;
  types: Map<string, EntryType>;
  spaces: Map<string, Space>;
}) {
  const facts = [
    at.sessions.length > 0 && calendarText.sessions(at.sessions.length),
    at.minutes > 0 && formatDuration(at.minutes),
    at.advances > 0 && calendarText.advances(at.advances),
  ].filter(Boolean);
  const empty = at.sessions.length + at.progress.length + at.added.length === 0;

  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="text-[22px] leading-tight font-extrabold">{formatFullDay(at.day)}</h2>
        {facts.length > 0 && <p className="font-bold text-muted-foreground">{facts.join(' · ')}</p>}
      </div>
      {future ? (
        <p className="text-muted-foreground">{calendarText.future}</p>
      ) : (
        <DayWords at={at} userId={userId} />
      )}
      {at.sessions.length > 0 && <DaySessions at={at} spaces={spaces} />}
      {at.progress.length > 0 && (
        <Part title={calendarText.progressTitle}>
          <ul className="flex flex-col gap-3">
            {at.progress.map((progress) => (
              <li key={progress.entry.id}>
                <ProgressLine progress={progress} types={types} />
              </li>
            ))}
          </ul>
        </Part>
      )}
      {at.added.length > 0 && <AddedEntries added={at.added} types={types} />}
      {empty && !future && <p className="text-muted-foreground">{calendarText.nothing}</p>}
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="text-[17px] font-extrabold">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** The mark and the words of the day, saved as they change. */
function DayWords({ at, userId }: { at: Day; userId: string }) {
  const id = useId();
  const online = useOnline();
  const failed = useSendingFailed();
  const waiting = useKeptDays(userId).some((one) => one.day === at.day);
  const [changed, setChanged] = useState(false);

  function change(patch: DayNotePatch) {
    setChanged(true);
    keepDay(userId, at.day, patch);
  }

  let status = '';
  if (waiting) status = online && !failed ? common.saving : calendarText.kept;
  else if (changed) status = common.saved;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-3">
          <p id={`${id}-rating`} className="text-[15px] font-extrabold text-sidebar-foreground">
            {calendarText.rating}
          </p>
          <p role="status" className="text-sm font-bold text-muted-foreground">
            {status}
          </p>
        </div>
        <RatingInput
          day={at.day}
          rating={at.rating}
          labelledBy={`${id}-rating`}
          onRate={(rating) => change({ rating })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="text-[15px] font-extrabold text-sidebar-foreground">
          {calendarText.words}
        </label>
        <Textarea
          id={id}
          value={at.note}
          maxLength={DAY_NOTE_MAX}
          placeholder={calendarText.wordsPlaceholder}
          onChange={(event) => change({ note: event.target.value })}
        />
      </div>
    </div>
  );
}

/** Five stars, as radio buttons: the arrow keys and the screen readers work as with any choice. */
function RatingInput({
  day,
  rating,
  labelledBy,
  onRate,
}: {
  day: string;
  rating: Rating | null;
  labelledBy: string;
  onRate: (rating: Rating | null) => void;
}) {
  return (
    <div className="-ml-1.5 flex items-center gap-1 pointer-coarse:-ml-2">
      <div role="radiogroup" aria-labelledby={labelledBy} className="flex">
        {DAY_RATINGS.map((value) => (
          <label
            key={value}
            className="relative cursor-pointer rounded-lg p-1.5 hover:bg-secondary has-focus-visible:outline-3 has-focus-visible:outline-ring pointer-coarse:p-2"
          >
            <input
              type="radio"
              name={`rating-${day}`}
              className="sr-only"
              aria-label={calendarText.stars(value)}
              checked={rating === value}
              onChange={() => onRate(value)}
            />
            <Star
              aria-hidden="true"
              className={cn(
                'size-7',
                rating !== null && value <= rating
                  ? 'fill-current text-[#ffd37a]'
                  : 'text-muted-foreground/60',
              )}
            />
          </label>
        ))}
      </div>
      {rating !== null && (
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground"
          aria-label={calendarText.clearRating}
          title={calendarText.clearRating}
          onClick={() => onRate(null)}
        >
          <XIcon aria-hidden="true" className="size-5" />
        </Button>
      )}
    </div>
  );
}

function DaySessions({ at, spaces }: { at: Day; spaces: Map<string, Space> }) {
  const pictures = useFileLinks(at.sessions.flatMap((session) => session.picture_id ?? []));
  return (
    <Part title={calendarText.sessionsTitle}>
      <ul className="flex flex-col gap-3">
        {at.sessions.map((session) => (
          <li key={session.id}>
            <SessionCard
              session={{ ...session, content_text: session.text }}
              picture={session.picture_id ? pictures.data?.[session.picture_id] : undefined}
              label={session.space_ids.map((id) => {
                const space = spaces.get(id);
                return (
                  space && (
                    <span key={id} className="flex items-center gap-2">
                      <SpaceDot color={space.color} />
                      {space.name}
                    </span>
                  )
                );
              })}
            />
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** An entry by its title, with the icon of its type; a skill opens in its space. */
function EntryLine({
  entry,
  types,
  children,
}: {
  entry: DayEntry;
  types: Map<string, EntryType>;
  children?: ReactNode;
}) {
  const type = types.get(entry.type_id);
  const space = entry.space_ids[0];
  const to =
    type?.system_kind === 'skill' && space
      ? `/espaces/${space}?competence=${entry.id}`
      : `/fiches/${entry.id}`;
  return (
    <div className="flex min-w-0 gap-2.5">
      <TypeIcon
        icon={type?.icon ?? null}
        className="mt-0.5 size-5 shrink-0 text-muted-foreground"
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <Link to={to} className="font-bold break-words hover:underline">
          {entry.title.trim() || common.untitled}
        </Link>
        {children}
      </div>
    </div>
  );
}

function ProgressLine({
  progress,
  types,
}: {
  progress: DayProgress;
  types: Map<string, EntryType>;
}) {
  const { entry, added, reached, level, items, fields, worked } = progress;
  const said = [
    reached && calendarText.reached,
    level && calendarText.level(LEVEL_NAMES[level.from], LEVEL_NAMES[level.to]),
    ...fields.map(({ label, from, to }) => calendarText.field(label, from, to)),
    // What a session says of a skill, when nothing else moved: it was worked on.
    ...(advanceCount(progress) === 0 ? (worked?.length ? worked : [calendarText.worked]) : []),
    added && calendarText.isNew,
  ].filter(Boolean);
  return (
    <EntryLine entry={entry} types={types}>
      {said.length > 0 && <p className="text-sm text-muted-foreground">{said.join(' · ')}</p>}
      {items.length > 0 && (
        <p className="text-sm break-words text-accent-foreground">✓ {items.join(', ')}</p>
      )}
    </EntryLine>
  );
}

function AddedEntries({ added, types }: { added: DayEntry[]; types: Map<string, EntryType> }) {
  const [all, setAll] = useState(false);
  // One more line would take the place of the button.
  const shown = all || added.length <= ADDED_SHOWN + 1 ? added : added.slice(0, ADDED_SHOWN);
  return (
    <Part title={calendarText.addedTitle}>
      <ul className="flex flex-col gap-2.5">
        {shown.map((entry) => (
          <li key={entry.id}>
            <EntryLine entry={entry} types={types} />
          </li>
        ))}
      </ul>
      {shown.length < added.length && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(true)}>
          {calendarText.showOthers(added.length - shown.length)}
        </Button>
      )}
    </Part>
  );
}
