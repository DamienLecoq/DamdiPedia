import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { LoadError, Loading, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/form-controls';
import {
  useGoals,
  useLinkEntries,
  useRemoveLink,
  useSkillLinks,
  useSkills,
  useSpaces,
} from '@/data/queries';
import type { GoalSummary, LinkKind, SkillLink, SkillSummary } from '@/data/repo';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { skillsText } from '@/texts/skills';

type Group = keyof typeof skillsText.groups;
type Choice = keyof typeof skillsText.choices;

/** Each choice as a link: « contient Y » is « Y fait partie de cette compétence ». */
const CHOICES: Record<Choice, { kind: LinkKind; reversed: boolean }> = {
  requires: { kind: 'prerequisite_of', reversed: true },
  unlocks: { kind: 'prerequisite_of', reversed: false },
  part_of: { kind: 'part_of', reversed: false },
  contains: { kind: 'part_of', reversed: true },
  goal: { kind: 'related_to', reversed: false },
};

interface Linked {
  relationId: string;
  id: string;
  title: string;
  /** Where it opens. */
  href: string;
  /** The space it belongs to, when it is not this one. */
  elsewhere: string | null;
}

/** The group of a link, seen from the skill; null when it is not shown here. */
function groupOf(link: SkillLink, skillId: string, goalIds: Set<string>): Group | null {
  const from = link.from_id === skillId;
  const other = from ? link.to_id : link.from_id;
  if (link.kind === 'prerequisite_of') return from ? 'unlocks' : 'requires';
  if (link.kind === 'part_of') return from ? 'part_of' : 'contains';
  if (link.kind === 'related_to') return goalIds.has(other) ? 'goals' : 'related_to';
  return null;
}

/**
 * The links of a skill, in its panel (spec 6.4): what it needs first, what it opens, what it is
 * part of, what it holds, and the goals it serves. They draw the path and the tree.
 */
export function SkillLinks({ skill, spaceId }: { skill: SkillSummary; spaceId: string }) {
  const skills = useSkills();
  const goals = useGoals();
  const links = useSkillLinks();
  const spaces = useSpaces();

  if (links.isPending || goals.isPending || skills.isPending || spaces.isPending)
    return <Loading />;
  if (links.isError) return <LoadError error={links.error} onRetry={() => void links.refetch()} />;
  if (goals.isError) return <LoadError error={goals.error} onRetry={() => void goals.refetch()} />;
  if (skills.isError)
    return <LoadError error={skills.error} onRetry={() => void skills.refetch()} />;
  if (spaces.isError)
    return <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;

  return (
    <LinksBody
      skill={skill}
      spaceId={spaceId}
      skills={skills.data}
      goals={goals.data}
      links={links.data}
      spaceNames={new Map(spaces.data.map((space) => [space.id, space.name]))}
    />
  );
}

function LinksBody({
  skill,
  spaceId,
  skills,
  goals,
  links,
  spaceNames,
}: {
  skill: SkillSummary;
  spaceId: string;
  skills: SkillSummary[];
  goals: GoalSummary[];
  links: SkillLink[];
  spaceNames: Map<string, string>;
}) {
  const remove = useRemoveLink();
  const skillsById = new Map(skills.map((other) => [other.id, other]));
  const goalsById = new Map(goals.map((goal) => [goal.id, goal]));
  const goalIds = new Set(goalsById.keys());

  const groups = new Map<Group, Linked[]>();
  for (const link of links) {
    if (link.from_id !== skill.id && link.to_id !== skill.id) continue;
    const group = groupOf(link, skill.id, goalIds);
    const otherId = link.from_id === skill.id ? link.to_id : link.from_id;
    const other = skillsById.get(otherId) ?? goalsById.get(otherId);
    if (group === null || other === undefined) continue;
    const isGoal = goalsById.has(otherId);
    const here = other.space_ids.includes(spaceId);
    const home = here ? spaceId : (other.space_ids[0] ?? spaceId);
    groups.set(group, [
      ...(groups.get(group) ?? []),
      {
        relationId: link.id,
        id: otherId,
        title: other.title.trim() || common.untitled,
        href: isGoal ? `/fiches/${otherId}` : `/espaces/${home}?competence=${otherId}`,
        elsewhere: here ? null : (spaceNames.get(home) ?? null),
      },
    ]);
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted-foreground">{skillsText.linksIntro}</p>
      {groups.size === 0 ? (
        <p className="text-muted-foreground">{skillsText.noLinks}</p>
      ) : (
        (Object.keys(skillsText.groups) as Group[])
          .filter((group) => groups.has(group))
          .map((group) => (
            <div key={group} className="flex flex-col gap-2">
              <h4 className="text-[15px] font-extrabold text-muted-foreground">
                {skillsText.groups[group]}
              </h4>
              <ul className="flex flex-col gap-1">
                {(groups.get(group) ?? []).map((linked) => (
                  <li key={linked.relationId} className="flex items-center gap-2">
                    <Link
                      to={linked.href}
                      className="min-w-0 flex-1 rounded-lg px-2 py-1.5 font-bold break-words hover:bg-secondary"
                    >
                      {linked.title}
                      {linked.elsewhere && (
                        <span className="font-normal text-muted-foreground">
                          {' · '}
                          {skillsText.elsewhere(linked.elsewhere)}
                        </span>
                      )}
                    </Link>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-9 shrink-0 px-0"
                      aria-label={skillsText.removeLink(linked.title)}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(linked.relationId)}
                    >
                      <X aria-hidden="true" className="size-[18px]" />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ))
      )}
      {remove.isError && <Problem>{describeError(remove.error)}</Problem>}
      <AddLink
        skill={skill}
        skills={skills}
        goals={goals}
        links={links}
        spaceId={spaceId}
        spaceNames={spaceNames}
      />
    </div>
  );
}

/** « Cette compétence… demande d’abord… Hiragana » and « Relier ». */
function AddLink({
  skill,
  skills,
  goals,
  links,
  spaceId,
  spaceNames,
}: {
  skill: SkillSummary;
  skills: SkillSummary[];
  goals: GoalSummary[];
  links: SkillLink[];
  spaceId: string;
  spaceNames: Map<string, string>;
}) {
  const [choice, setChoice] = useState<Choice>('requires');
  const [target, setTarget] = useState('');
  const link = useLinkEntries();
  const { kind, reversed } = CHOICES[choice];

  // Already linked so, either way: not offered again.
  const taken = new Set(
    links
      .filter(
        (existing) =>
          existing.kind === kind && (existing.from_id === skill.id || existing.to_id === skill.id),
      )
      .map((existing) => (existing.from_id === skill.id ? existing.to_id : existing.from_id)),
  );
  const candidates: { id: string; label: string }[] =
    choice === 'goal'
      ? goals
          .filter((goal) => !taken.has(goal.id))
          .map((goal) => ({ id: goal.id, label: goal.title.trim() || common.untitled }))
      : skills
          .filter((other) => other.id !== skill.id && !taken.has(other.id))
          // This space first, then the others.
          .sort(
            (a, b) =>
              Number(!a.space_ids.includes(spaceId)) - Number(!b.space_ids.includes(spaceId)),
          )
          .map((other) => {
            const title = other.title.trim() || common.untitled;
            const home = other.space_ids.includes(spaceId) ? null : other.space_ids[0];
            const space = home === undefined || home === null ? null : spaceNames.get(home);
            return { id: other.id, label: space ? `${title} · ${space}` : title };
          });
  const picked = candidates.some((candidate) => candidate.id === target) ? target : '';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (picked === '') return;
    try {
      await link.mutateAsync(
        reversed
          ? { fromId: picked, toId: skill.id, kind }
          : { fromId: skill.id, toId: picked, kind },
      );
      setTarget('');
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-3 border-t-2 border-border pt-4"
    >
      <label className="flex flex-col gap-2">
        <span className="font-extrabold">{skillsText.linkKind}</span>
        <NativeSelect
          value={choice}
          disabled={link.isPending}
          onChange={(event) => {
            setChoice(event.target.value as Choice);
            setTarget('');
            link.reset();
          }}
        >
          {(Object.keys(CHOICES) as Choice[]).map((key) => (
            <option key={key} value={key}>
              {skillsText.choices[key]}
            </option>
          ))}
        </NativeSelect>
      </label>
      {candidates.length === 0 ? (
        <p className="text-muted-foreground">{skillsText.noCandidate}</p>
      ) : (
        <>
          <label className="flex flex-col gap-2">
            <span className="font-extrabold">
              {choice === 'goal' ? skillsText.linkTargetGoal : skillsText.linkTarget}
            </span>
            <NativeSelect
              value={picked}
              disabled={link.isPending}
              onChange={(event) => setTarget(event.target.value)}
            >
              <option value="">{skillsText.choose}</option>
              {candidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button
            type="submit"
            variant="outline"
            className="self-start"
            disabled={picked === '' || link.isPending}
          >
            {link.isPending ? skillsText.linking : skillsText.link}
          </Button>
        </>
      )}
      {link.isError && <Problem>{describeError(link.error)}</Problem>}
    </form>
  );
}
