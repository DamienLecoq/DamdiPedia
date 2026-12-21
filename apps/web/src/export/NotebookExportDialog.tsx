import type { EntryType, Space } from '@damdipedia/shared';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { LoadError, Loading, Problem, TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/form-controls';
import { useSkills, useSpaceEntries, useTypes } from '@/data/queries';
import { useServices } from '@/services';
import { describeError } from '@/texts/errors';
import { notebookText } from '@/texts/notebook';
import { download } from './download';
import { buildNotebookFile } from './notebook-export';

interface Group {
  key: string;
  name: string;
  icon: string | null;
  entries: { id: string; title: string }[];
}

type ExportState =
  | { step: 'idle' }
  | { step: 'running'; done: number; total: number }
  | { step: 'done'; name: string }
  | { step: 'failed'; error: unknown };

const byTitle = (a: { title: string }, b: { title: string }) =>
  a.title.localeCompare(b.title, 'fr', { numeric: true, sensitivity: 'base' });

/**
 * « Exporter pour Gemini Notebook » (spec 8.9): the entries of a space and its skills, all checked,
 * by type; those left checked become one Markdown file to add to the space's notebook. Each opening
 * starts afresh.
 */
export function NotebookExportDialog({
  space,
  open,
  onOpenChange,
}: {
  space: Space;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <NotebookExport space={space} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function groupsOf(
  types: EntryType[],
  entries: { id: string; type_id: string; title: string }[],
  skills: { id: string; title: string }[],
): Group[] {
  const groups: Group[] = types
    .filter((type) => type.system_kind === null)
    .map((type) => ({
      key: type.id,
      name: type.name,
      icon: type.icon,
      entries: entries.filter((entry) => entry.type_id === type.id).sort(byTitle),
    }))
    .filter((group) => group.entries.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  if (skills.length > 0) {
    const skillType = types.find((type) => type.system_kind === 'skill');
    groups.push({
      key: 'skills',
      name: notebookText.skills,
      icon: skillType?.icon ?? null,
      entries: skills,
    });
  }
  return groups;
}

function NotebookExport({ space, onClose }: { space: Space; onClose: () => void }) {
  const { repo } = useServices();
  const types = useTypes();
  const entries = useSpaceEntries(space.id);
  const skills = useSkills();
  // What is left out: everything is checked at first, entries loaded later too.
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<ExportState>({ step: 'idle' });

  const header = (
    <DialogHeader>
      <DialogTitle>{notebookText.title}</DialogTitle>
      <DialogDescription>{notebookText.intro}</DialogDescription>
    </DialogHeader>
  );

  const failed = types.isError ? types : entries.isError ? entries : skills.isError ? skills : null;
  if (failed) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <LoadError error={failed.error} onRetry={() => void failed.refetch()} />
      </div>
    );
  }
  if (!types.data || !entries.data || !skills.data) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <Loading />
      </div>
    );
  }

  if (state.step === 'done') {
    return (
      <div className="flex flex-col gap-5">
        <DialogHeader>
          <DialogTitle>{notebookText.done}</DialogTitle>
          <DialogDescription>{notebookText.doneBody(state.name)}</DialogDescription>
        </DialogHeader>
        <p className="text-muted-foreground">{notebookText.filesHint}</p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setState({ step: 'idle' })}>
            {notebookText.again}
          </Button>
          {space.notebook_url ? (
            <a
              href={space.notebook_url}
              target="_blank"
              rel="noreferrer noopener"
              className={buttonVariants()}
              onClick={onClose}
            >
              <ExternalLink aria-hidden="true" className="size-5" />
              {notebookText.openNotebook}
            </a>
          ) : (
            <Button onClick={onClose}>{notebookText.close}</Button>
          )}
        </DialogFooter>
      </div>
    );
  }

  const groups = groupsOf(
    types.data,
    entries.data,
    skills.data.filter((skill) => skill.space_ids.includes(space.id)),
  );
  const ordered = groups.flatMap((group) => group.entries);
  const chosen = ordered.filter((entry) => !unchecked.has(entry.id)).map((entry) => entry.id);
  const running = state.step === 'running';
  const allChecked = chosen.length === ordered.length;

  const toggle = (id: string, checked: boolean) => {
    const next = new Set(unchecked);
    if (checked) next.delete(id);
    else next.add(id);
    setUnchecked(next);
  };

  async function run() {
    setState({ step: 'running', done: 0, total: chosen.length });
    try {
      const file = await buildNotebookFile(
        repo,
        { title: space.name, entryIds: chosen, types: types.data ?? [] },
        (done, total) => setState({ step: 'running', done, total }),
      );
      download(file.blob, file.name);
      setState({ step: 'done', name: file.name });
    } catch (error) {
      setState({ step: 'failed', error });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {header}
      {ordered.length === 0 ? (
        <p>{notebookText.none}</p>
      ) : (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            disabled={running}
            onClick={() =>
              setUnchecked(allChecked ? new Set(ordered.map((entry) => entry.id)) : new Set())
            }
          >
            {allChecked ? notebookText.noneChecked : notebookText.all}
          </Button>
          <div className="flex max-h-72 flex-col gap-4 overflow-y-auto rounded-xl border-2 border-border p-3">
            {groups.map((group) => (
              <fieldset key={group.key} className="flex flex-col gap-1">
                <legend className="mb-1 flex items-center gap-2 font-extrabold">
                  <TypeIcon icon={group.icon} className="size-5 text-muted-foreground" />
                  {group.name}
                </legend>
                {group.entries.map((entry) => (
                  <label
                    key={entry.id}
                    className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-secondary"
                  >
                    <Checkbox
                      checked={!unchecked.has(entry.id)}
                      disabled={running}
                      onChange={(event) => toggle(entry.id, event.target.checked)}
                    />
                    <span className="min-w-0 break-words">
                      {entry.title.trim() || notebookText.untitled}
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </>
      )}
      {running && (
        <p role="status" className="text-muted-foreground">
          {notebookText.preparing(state.done, state.total)}
        </p>
      )}
      {state.step === 'failed' && <Problem>{describeError(state.error)}</Problem>}
      <DialogFooter>
        <Button disabled={running || chosen.length === 0} onClick={() => void run()}>
          {notebookText.download(chosen.length)}
        </Button>
      </DialogFooter>
    </div>
  );
}
