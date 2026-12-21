import type { PathResource, SourcePath, Space } from '@damdipedia/shared';
import { FileText, LoaderCircle, PlayCircle, Video } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { FormField, Problem } from '@/components/common';
import { LineItem } from '@/components/LineItem';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox, NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useApplySourcePath, useBuildSourcePath } from '@/data/queries';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { sourcePathText } from '@/texts/source-path';
import {
  keptSkills,
  pathHasProblems,
  pathSkillProblem,
  pathSkillSummary,
  isPart,
  pathToApply,
  reviewOfPath,
  type PathSkillLine,
} from './source-path-review';

/**
 * « Construire un parcours » (lot added to step 4): the space, then the path the AI reads in the
 * source, reviewed line by line, then created; the space opens on its first skill. Each opening
 * starts afresh.
 */
export function SourcePathDialog({
  sourceId,
  spaceIds,
  spaces,
  open,
  onOpenChange,
}: {
  sourceId: string;
  spaceIds: readonly string[];
  spaces: readonly Space[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <SourcePathFlow
          sourceId={sourceId}
          spaces={spaces.filter((space) => spaceIds.includes(space.id))}
        />
      </DialogContent>
    </Dialog>
  );
}

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : describeError(error);
}

function SourcePathFlow({ sourceId, spaces }: { sourceId: string; spaces: readonly Space[] }) {
  const build = useBuildSourcePath();
  const [spaceId, setSpaceId] = useState(spaces[0]?.id ?? '');
  const [path, setPath] = useState<SourcePath | null>(null);
  const space = spaces.find((candidate) => candidate.id === spaceId);

  async function start() {
    try {
      setPath(await build.mutateAsync({ source_id: sourceId, space_id: spaceId }));
    } catch {
      // Shown below from the mutation state.
    }
  }

  if (path && space)
    return (
      <PathReview
        sourceId={sourceId}
        spaceId={space.id}
        path={path}
        onAgain={() => {
          setPath(null);
          build.reset();
        }}
      />
    );

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{sourcePathText.title}</DialogTitle>
        <DialogDescription>{sourcePathText.intro}</DialogDescription>
      </DialogHeader>
      {spaces.length === 0 ? (
        <p>{sourcePathText.noSpace}</p>
      ) : spaces.length === 1 ? (
        <p className="text-muted-foreground">{sourcePathText.inSpace(spaces[0]?.name ?? '')}</p>
      ) : (
        <FormField
          label={sourcePathText.space}
          htmlFor="source-path-space"
          hint={sourcePathText.spaceHint}
        >
          <NativeSelect
            id="source-path-space"
            value={spaceId}
            disabled={build.isPending}
            onChange={(event) => setSpaceId(event.target.value)}
          >
            {spaces.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}
      {build.isPending && (
        <div role="status" className="flex flex-col gap-1">
          <p className="flex items-center gap-3">
            <LoaderCircle
              aria-hidden="true"
              className="size-5 shrink-0 animate-spin motion-reduce:animate-none"
            />
            {sourcePathText.building}
          </p>
          <p className="text-muted-foreground">{sourcePathText.buildingLong}</p>
        </div>
      )}
      {build.isError && <Problem>{errorText(build.error)}</Problem>}
      {spaces.length > 0 && (
        <DialogFooter>
          <Button autoFocus disabled={build.isPending || !space} onClick={() => void start()}>
            {sourcePathText.build}
          </Button>
        </DialogFooter>
      )}
    </div>
  );
}

function PathReview({
  sourceId,
  spaceId,
  path,
  onAgain,
}: {
  sourceId: string;
  spaceId: string;
  path: SourcePath;
  onAgain: () => void;
}) {
  const navigate = useNavigate();
  const apply = useApplySourcePath();
  const [lines, setLines] = useState<PathSkillLine[]>(() => reviewOfPath(path));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const kept = keptSkills(lines).length;
  const blocked = pathHasProblems(lines);

  function change(key: string, update: (line: PathSkillLine) => PathSkillLine) {
    setLines((current) => current.map((line) => (line.key === key ? update(line) : line)));
  }

  async function create() {
    const skills = pathToApply(lines);
    try {
      const applied = await apply.mutateAsync({ spaceId, sourceId, skills });
      // The space opens on the first skill with things to know, rather than on its chapter.
      const index = skills.findIndex((skill) => skill.items.length > 0);
      const first =
        applied.skill_ids.length === skills.length && index >= 0
          ? applied.skill_ids[index]
          : applied.skill_ids[0];
      await navigate(first ? `/espaces/${spaceId}?competence=${first}` : `/espaces/${spaceId}`);
    } catch {
      // Shown below from the mutation state.
    }
  }

  function skillItem(line: PathSkillLine) {
    const id = `source-path-${line.key}`;
    const title = line.title.trim() || common.untitled;
    const problem = pathSkillProblem(line);
    // A chapter already there, without things to know, has nothing to change.
    const details = line.existingId === null || line.items.length > 0;
    return (
      <LineItem
        key={line.key}
        id={id}
        className={isPart(lines, line) ? 'ml-6 sm:ml-10' : undefined}
        label={
          line.existingId === null
            ? sourcePathText.createSkill(title)
            : sourcePathText.completeSkill(title)
        }
        detail={pathSkillSummary(lines, line)}
        checked={line.kept}
        onCheckedChange={(on) => change(line.key, (current) => ({ ...current, kept: on }))}
        open={open.has(line.key)}
        onOpenChange={(on) =>
          setOpen((set) => {
            const next = new Set(set);
            if (on) next.add(line.key);
            else next.delete(line.key);
            return next;
          })
        }
      >
        {details && (
          <>
            {line.existingId === null && (
              <FormField label={sourcePathText.skillTitle} htmlFor={`${id}-title`}>
                <Input
                  id={`${id}-title`}
                  maxLength={200}
                  value={line.title}
                  onChange={(event) =>
                    change(line.key, (current) => ({ ...current, title: event.target.value }))
                  }
                />
              </FormField>
            )}
            {problem && <p className="text-sm font-bold text-destructive">{problem}</p>}
            {line.items.length > 0 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-[15px] font-extrabold text-sidebar-foreground">
                  {sourcePathText.items}
                </legend>
                <ul className="flex flex-col gap-3">
                  {line.items.map((item) => (
                    <li key={item.key} className="flex items-start gap-3">
                      <Checkbox
                        className="mt-2.5 size-6"
                        aria-label={
                          item.existingItemId === null
                            ? sourcePathText.keepItem(item.label.trim() || common.untitled)
                            : sourcePathText.keepAttach(item.label)
                        }
                        checked={item.kept}
                        onChange={(event) =>
                          change(line.key, (current) => ({
                            ...current,
                            items: current.items.map((candidate) =>
                              candidate.key === item.key
                                ? { ...candidate, kept: event.target.checked }
                                : candidate,
                            ),
                          }))
                        }
                      />
                      <div
                        className={cn(
                          'flex min-w-0 flex-1 flex-col gap-1',
                          !item.kept && 'opacity-60',
                        )}
                      >
                        {item.existingItemId !== null ? (
                          <p className="py-2.5 break-words">
                            {sourcePathText.attachTo(item.label)}
                          </p>
                        ) : (
                          <Input
                            aria-label={sourcePathText.itemLabel}
                            className="h-11"
                            maxLength={300}
                            disabled={!item.kept}
                            value={item.label}
                            onChange={(event) =>
                              change(line.key, (current) => ({
                                ...current,
                                items: current.items.map((candidate) =>
                                  candidate.key === item.key
                                    ? { ...candidate, label: event.target.value }
                                    : candidate,
                                ),
                              }))
                            }
                          />
                        )}
                        {item.resources.length > 0
                          ? item.resources.map((resource) => (
                              <ResourceChip
                                key={`${resource.entry_id}-${resource.file_id}-${resource.page}-${resource.transcript_id}-${resource.start_s}`}
                                resource={resource}
                              />
                            ))
                          : item.general && (
                              <span
                                className="text-sm text-muted-foreground"
                                title={sourcePathText.general}
                              >
                                {sourcePathText.generalMark}
                              </span>
                            )}
                      </div>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
          </>
        )}
      </LineItem>
    );
  }

  let action: ReactNode = sourcePathText.createSome(kept);
  if (apply.isPending) action = sourcePathText.creating;

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{sourcePathText.reviewTitle}</DialogTitle>
        {path.intro && <DialogDescription>{path.intro}</DialogDescription>}
      </DialogHeader>
      <p className="text-muted-foreground">{sourcePathText.reviewIntro}</p>
      {path.truncated && <p className="text-muted-foreground">{sourcePathText.truncated}</p>}
      <ul className="flex flex-col gap-3">{lines.map(skillItem)}</ul>
      {kept === 0 && <p>{sourcePathText.nothing}</p>}
      {blocked && <Problem>{sourcePathText.fixFirst}</Problem>}
      {apply.isError && <Problem>{errorText(apply.error)}</Problem>}
      <DialogFooter>
        <Button variant="ghost" disabled={apply.isPending} onClick={onAgain}>
          {sourcePathText.again}
        </Button>
        <Button
          autoFocus
          disabled={apply.isPending || blocked || kept === 0}
          onClick={() => void create()}
        >
          {action}
        </Button>
      </DialogFooter>
    </div>
  );
}

/** Where a thing to know is learned: a lesson of the playlist, or a page of a file. */
export function ResourceChip({
  resource,
}: {
  resource: Pick<PathResource, 'file_id' | 'label'> & { transcript_id?: string | null };
}) {
  const Icon = resource.transcript_id ? Video : resource.file_id === null ? PlayCircle : FileText;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="truncate">{resource.label}</span>
    </span>
  );
}
