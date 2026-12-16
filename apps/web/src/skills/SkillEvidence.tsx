import { X } from 'lucide-react';
import { Link } from 'react-router';
import { LoadError, Loading, Problem, SpaceDot } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useRemoveLink, useSkillEvidence, useSpaces } from '@/data/queries';
import type { SkillEvidence as Evidence } from '@/data/repo';
import { formatLongDay } from '@/lib/dates';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { skillsText } from '@/texts/skills';

/**
 * What proves a skill, on a timeline (spec 6.4): the latest first, each with its day, its space and
 * the note the Librarian wrote (a difficulty, what was done). An evidence can be taken away.
 */
export function SkillEvidence({ skillId }: { skillId: string }) {
  const evidence = useSkillEvidence(skillId);
  const spaces = useSpaces();
  const remove = useRemoveLink();

  if (evidence.isPending) return <Loading />;
  if (evidence.isError) {
    return <LoadError error={evidence.error} onRetry={() => void evidence.refetch()} />;
  }
  const spaceById = new Map((spaces.data ?? []).map((space) => [space.id, space]));
  const title = (item: Evidence) =>
    item.system_kind === 'session'
      ? skillsText.evidenceSession
      : item.title.trim() || common.untitled;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{skillsText.evidenceIntro}</p>
      {evidence.data.length === 0 ? (
        <p className="text-muted-foreground">{skillsText.evidenceNone}</p>
      ) : (
        <ol
          aria-label={skillsText.evidence}
          className="ml-2 flex flex-col gap-5 border-l-2 border-border-strong pl-6"
        >
          {evidence.data.map((item) => {
            const space = item.space_ids
              .map((id) => spaceById.get(id))
              .find((candidate) => candidate !== undefined);
            return (
              <li key={item.relation_id} className="relative flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className="absolute top-1 -left-[33px] size-4 rounded-full border-[3px] border-primary bg-card"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-x-3 text-sm font-extrabold text-muted-foreground">
                    <span>{formatLongDay(item.day)}</span>
                    {space && (
                      <span className="flex items-center gap-2">
                        <SpaceDot color={space.color} />
                        {space.name}
                      </span>
                    )}
                  </p>
                  <Link
                    to={`/fiches/${item.entry_id}`}
                    className="font-extrabold break-words underline-offset-4 hover:underline"
                  >
                    {title(item)}
                  </Link>
                  {item.note && <p className="break-words">{item.note}</p>}
                  {item.system_kind === 'session' && item.excerpt && (
                    <p className="line-clamp-2 text-sm break-words text-muted-foreground">
                      {item.excerpt}
                    </p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-9 shrink-0 px-0"
                  aria-label={skillsText.removeEvidence(title(item))}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(item.relation_id)}
                >
                  <X aria-hidden="true" className="size-5" />
                </Button>
              </li>
            );
          })}
        </ol>
      )}
      {remove.isError && <Problem>{describeError(remove.error)}</Problem>}
    </div>
  );
}
