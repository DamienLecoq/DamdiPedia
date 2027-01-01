import {
  formatDuration,
  LEVEL_NAMES,
  recapOfDays,
  type Day,
  type EntryType,
  type Recap as RecapData,
  type Space,
} from '@damdipedia/shared';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { SpaceDot, TypeIcon } from '@/components/common';
import { formatFullDay } from '@/lib/dates';
import { spaceColorValue } from '@/lib/space-colors';
import { calendarText } from '@/texts/calendar';
import { EntryLine, EntryNames, Part, ShortList } from './parts';

/**
 * What a month or a year held, once its days are put together (step 14, lot 2): the time of each
 * space, what moved from the first day to the last, and the best days. A part with nothing to say
 * is not there.
 */
export function Recap({
  days,
  spaces,
  types,
  onChooseDay,
  withGoals = true,
}: {
  days: readonly Day[];
  spaces: Map<string, Space>;
  types: Map<string, EntryType>;
  onChooseDay: (day: string) => void;
  /** Without them, when they are shown elsewhere on the screen. */
  withGoals?: boolean;
}) {
  const recap = useMemo(() => recapOfDays(days), [days]);
  const { goals, skills, states, growth, best } = recap;
  return (
    <>
      {recap.spaces.length > 0 && <SpaceTimes recap={recap} spaces={spaces} />}
      {withGoals && goals.length > 0 && (
        <Part title={calendarText.goalsTitle}>
          <ShortList items={goals} keyOf={({ entry }) => entry.id}>
            {({ entry, day }) => (
              <EntryLine entry={entry} types={types}>
                <p className="text-sm text-muted-foreground">{formatFullDay(day)}</p>
              </EntryLine>
            )}
          </ShortList>
        </Part>
      )}
      {skills.length > 0 && (
        <Part title={calendarText.skillsTitle}>
          <ShortList items={skills} keyOf={({ entry }) => entry.id}>
            {({ entry, level, items }) => (
              <EntryLine entry={entry} types={types}>
                <p className="text-sm text-muted-foreground">
                  {[
                    level && calendarText.level(LEVEL_NAMES[level.from], LEVEL_NAMES[level.to]),
                    items > 0 && calendarText.learned(items),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </EntryLine>
            )}
          </ShortList>
        </Part>
      )}
      {states.length + growth.length > 0 && (
        <Part title={calendarText.entriesTitle}>
          {states.length > 0 && (
            <ShortList
              items={states}
              keyOf={({ type_id, field, to }) => `${type_id}:${field}:${to ?? ''}`}
            >
              {({ type_id, label, to, entries }) => (
                <div className="flex min-w-0 gap-2.5">
                  <TypeIcon
                    icon={types.get(type_id)?.icon ?? null}
                    className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="font-bold break-words">
                      {calendarText.state(types.get(type_id)?.name ?? '', to ?? label)}
                      {entries.length > 1 && (
                        <span className="text-muted-foreground"> ({entries.length})</span>
                      )}
                    </p>
                    <EntryNames entries={entries} types={types} />
                  </div>
                </div>
              )}
            </ShortList>
          )}
          {growth.length > 0 && (
            <ShortList items={growth} keyOf={({ entry, label }) => `${entry.id}:${label}`}>
              {({ entry, label, from, to }) => (
                <EntryLine entry={entry} types={types}>
                  <p className="text-sm text-muted-foreground">
                    {calendarText.field(label, from, to)}
                  </p>
                </EntryLine>
              )}
            </ShortList>
          )}
        </Part>
      )}
      {best.length > 0 && (
        <Part title={calendarText.bestTitle}>
          <ShortList
            items={best}
            keyOf={({ day }) => day}
            inOrder={(a, b) => a.day.localeCompare(b.day)}
          >
            {({ day, rating, note }) => (
              <button
                type="button"
                onClick={() => onChooseDay(day)}
                className="group flex w-full min-w-0 flex-col gap-0.5 rounded-lg text-left"
              >
                <span className="flex w-full flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-bold group-hover:underline">{formatFullDay(day)}</span>
                  {rating !== null && (
                    <span
                      role="img"
                      aria-label={calendarText.stars(rating)}
                      className="text-sm text-[#ffd37a]"
                    >
                      {'★'.repeat(rating)}
                    </span>
                  )}
                </span>
                {note.trim() !== '' && (
                  <span className="line-clamp-3 text-sm break-words text-muted-foreground italic">
                    {note}
                  </span>
                )}
              </button>
            )}
          </ShortList>
        </Part>
      )}
    </>
  );
}

/** The time of each space, as bars; by the number of sessions when none has a duration. */
function SpaceTimes({ recap, spaces }: { recap: RecapData; spaces: Map<string, Space> }) {
  const timed = recap.total.minutes > 0;
  const size = (one: RecapData['spaces'][number]) => (timed ? one.minutes : one.count);
  const max = Math.max(...recap.spaces.map(size));
  return (
    <Part title={timed ? calendarText.timeTitle : calendarText.sessionsBySpace}>
      <ShortList items={recap.spaces} keyOf={({ space_id }) => space_id}>
        {(one) => {
          const space = spaces.get(one.space_id);
          return (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 font-bold">
                  <SpaceDot color={space?.color ?? null} />
                  {space ? (
                    <Link to={`/espaces/${space.id}`} className="min-w-0 truncate hover:underline">
                      {space.name}
                    </Link>
                  ) : (
                    calendarText.noSpace
                  )}
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {[
                    one.minutes > 0 && formatDuration(one.minutes),
                    calendarText.sessions(one.count),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <span aria-hidden="true" className="flex h-2 rounded-[4px] bg-secondary">
                <span
                  className="rounded-[4px]"
                  style={{
                    width: `${(size(one) / max) * 100}%`,
                    backgroundColor: spaceColorValue(space?.color ?? null),
                  }}
                />
              </span>
            </div>
          );
        }}
      </ShortList>
    </Part>
  );
}
