import { spaceActionAppliesTo, type AiAction, type Space } from '@damdipedia/shared';
import {
  ExternalLink,
  FileDown,
  Flag,
  LayoutDashboard,
  ListVideo,
  Plus,
  Settings,
  Video,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { LoadError, Loading, PageTitle, SpaceDot } from '@/components/common';
import { EmptyCard } from '@/components/EmptyCard';
import { MoreMenu } from '@/components/MoreMenu';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { SpaceActionPanel } from '@/actions/SpaceActionPanel';
import {
  useActions,
  useGoals,
  useMemoryAsk,
  useSkillLinks,
  useSkills,
  useSpaces,
} from '@/data/queries';
import { NewEntryDialog } from '@/entry/NewEntryDialog';
import { NotebookExportDialog } from '@/export/NotebookExportDialog';
import { useLeave } from '@/lib/way-back';
import { NewSkillDialog } from '@/skills/NewSkillDialog';
import { SkillMap } from '@/skills/SkillMap';
import { SkillPanel } from '@/skills/SkillPanel';
import { SpaceGoals } from '@/skills/SpaceGoals';
import { SpaceSessions } from '@/sessions/SpaceSessions';
import { PlaylistImportDialog } from '@/sources/PlaylistImportDialog';
import { VideoImportDialog } from '@/sources/VideoImportDialog';
import { dashboardsText } from '@/texts/dashboards';
import { notebookText } from '@/texts/notebook';
import { playlistText, videoImportText } from '@/texts/playlist';
import { spacesText } from '@/texts/spaces';
import { goalsText, skillsText } from '@/texts/skills';
import { SpaceViews } from '@/views/SpaceViews';

export function SpacePage() {
  const { spaceId = '' } = useParams();
  const spaces = useSpaces();

  if (spaces.isPending) return <Loading />;
  if (spaces.isError)
    return <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;
  const space = spaces.data.find((candidate) => candidate.id === spaceId);
  if (!space) return <EmptyCard>{spacesText.notFound}</EmptyCard>;
  // Keyed by space: moving to another space starts from a closed dialog.
  return <SpaceView key={space.id} space={space} spaces={spaces.data} />;
}

/**
 * The header of a space: its name, its colour, its notebook at hand, and « Plus ».
 */
function SpaceHeader({
  space,
  actions,
  running,
  onAction,
  onNewGoal,
  onImport,
  onImportVideo,
  onExport,
}: {
  space: Space;
  /** The actions on a whole space offered here (step 7, lot 3). */
  actions: AiAction[];
  running: boolean;
  onAction: (action: AiAction) => void;
  onNewGoal: () => void;
  onImport: () => void;
  onImportVideo: () => void;
  onExport: () => void;
}) {
  return (
    // On a phone the name takes the whole first line, the buttons go below it.
    <header className="flex flex-wrap items-start gap-x-4 gap-y-3">
      <div className="flex min-w-0 basis-full flex-col gap-2 sm:basis-0 sm:flex-1">
        <div className="flex min-w-0 items-center gap-3">
          <SpaceDot color={space.color} size={14} />
          <PageTitle className="min-w-0 break-words sm:truncate">{space.name}</PageTitle>
          {space.archived_at && (
            <span className="shrink-0 rounded-full border-2 border-border-strong px-3 py-0.5 text-[13px] font-extrabold text-muted-foreground">
              {spacesText.archived}
            </span>
          )}
        </div>
        {space.description && <p className="text-muted-foreground">{space.description}</p>}
      </div>
      {space.notebook_url && (
        <a
          href={space.notebook_url}
          target="_blank"
          rel="noreferrer noopener"
          title={notebookText.openTitle}
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'shrink-0' })}
        >
          <ExternalLink aria-hidden="true" className="size-5" />
          {notebookText.open}
        </a>
      )}
      <MoreMenu>
        {actions.map((action) => (
          <DropdownMenuItem key={action.id} disabled={running} onSelect={() => onAction(action)}>
            <Zap aria-hidden="true" />
            {action.name}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem asChild>
          <Link to={`/espaces/${space.id}/tableau-de-bord`}>
            <LayoutDashboard aria-hidden="true" />
            {dashboardsText.menu}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onNewGoal}>
          <Flag aria-hidden="true" />
          {goalsText.newGoal}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onImport}>
          <ListVideo aria-hidden="true" />
          {playlistText.menu}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onImportVideo}>
          <Video aria-hidden="true" />
          {videoImportText.menu}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onExport}>
          <FileDown aria-hidden="true" />
          {notebookText.menu}
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to={`/espaces/${space.id}/reglages`}>
            <Settings aria-hidden="true" />
            {spacesText.settings}
          </Link>
        </DropdownMenuItem>
      </MoreMenu>
    </header>
  );
}

/**
 * The entries of a space, under their heading, with « Nouvelle fiche »: the main action of a space
 * that follows no skill, a second one beside « Nouvelle compétence » otherwise.
 */
function SpaceEntries({
  space,
  primary,
  onNew,
}: {
  space: Space;
  primary: boolean;
  onNew: () => void;
}) {
  return (
    <section aria-labelledby="space-entries" className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <h2 id="space-entries" className="flex-1 text-[22px] font-extrabold">
          {spacesText.entries}
        </h2>
        <Button variant={primary ? 'primary' : 'outline'} size="sm" onClick={onNew}>
          <Plus aria-hidden="true" className="size-5" />
          {spacesText.newEntry}
        </Button>
      </div>
      <SpaceViews spaceId={space.id} defaultViewId={space.default_view_id} />
    </section>
  );
}

/**
 * A space (spec 7, plan lines 55, 56 and 67): its goals in a line, what was done there (its latest
 * sessions), then what is followed there. One that follows skills shows them first, as a path or a
 * tree; any other space, a way to start following some. Its entries come last, being the one part
 * that can be long.
 */
function SpaceView({ space, spaces }: { space: Space; spaces: Space[] }) {
  const [picking, setPicking] = useState(false);
  // What « Nouvelle compétence » or « Nouvel objectif » creates: kept while the dialog closes.
  const [kind, setKind] = useState<'skill' | 'goal'>('skill');
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importingVideo, setImportingVideo] = useState(false);
  const [exporting, setExporting] = useState(false);
  const actions = useActions();
  const memory = useMemoryAsk();
  const [action, setAction] = useState<AiAction | null>(null);
  const spaceActions = (actions.data ?? []).filter((one) => spaceActionAppliesTo(one, space.id));
  const runAction = (one: AiAction, mode = one.knowledge) => {
    setAction(one);
    memory.ask(one.instruction, mode, {
      space_id: space.id,
      ...(one.period_days !== null ? { period_days: one.period_days } : {}),
      output: one.output,
      action_name: one.name,
    });
  };
  const create = (next: 'skill' | 'goal') => {
    setKind(next);
    setCreating(true);
  };
  const navigate = useNavigate();
  const leave = useLeave();
  const [params] = useSearchParams();
  const skills = useSkills();
  const goals = useGoals();
  const links = useSkillLinks();
  // The skill open in its panel (spec 6.4): in the address, so that it can be linked to.
  const openSkill = params.get('competence');
  const spacePath = `/espaces/${space.id}`;

  const loading = skills.isPending || goals.isPending || links.isPending;
  const failed = skills.isError ? skills : goals.isError ? goals : links.isError ? links : null;
  const spaceSkills = skills.data?.filter((skill) => skill.space_ids.includes(space.id)) ?? [];
  const spaceGoals = goals.data?.filter((goal) => goal.space_ids.includes(space.id)) ?? [];

  let body;
  if (loading) {
    body = <Loading />;
  } else if (failed) {
    body = <LoadError error={failed.error} onRetry={() => void failed.refetch()} />;
  } else if (spaceSkills.length > 0) {
    body = (
      <>
        <Button className="self-start" onClick={() => create('skill')}>
          <Plus aria-hidden="true" className="size-5" />
          {skillsText.newSkill}
        </Button>
        <SkillMap
          spaceId={space.id}
          skills={skills.data ?? []}
          links={links.data ?? []}
          spaces={spaces}
          openId={openSkill}
        />
        <SpaceSessions spaceId={space.id} />
        <SpaceEntries space={space} primary={false} onNew={() => setPicking(true)} />
      </>
    );
  } else {
    body = (
      <>
        <SpaceSessions spaceId={space.id} />
        <section
          aria-labelledby="space-tracking"
          className="flex flex-col gap-3 rounded-2xl border-2 border-dashed border-border p-6"
        >
          <h2 id="space-tracking" className="text-[19px] font-extrabold">
            {spacesText.track}
          </h2>
          <p className="text-muted-foreground">{spacesText.trackIntro}</p>
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => create('skill')}
          >
            <Plus aria-hidden="true" className="size-5" />
            {skillsText.newSkill}
          </Button>
        </section>
        <SpaceEntries space={space} primary onNew={() => setPicking(true)} />
      </>
    );
  }

  return (
    <>
      <SpaceHeader
        space={space}
        onNewGoal={() => create('goal')}
        onImport={() => setImporting(true)}
        onImportVideo={() => setImportingVideo(true)}
        onExport={() => setExporting(true)}
        actions={spaceActions}
        running={memory.state?.status === 'asking'}
        onAction={(one) => runAction(one)}
      />
      <SpaceGoals goals={spaceGoals} />
      {action && memory.state && (
        <SpaceActionPanel
          space={space}
          action={action}
          state={memory.state}
          onRun={(mode) => runAction(action, mode)}
          onClose={() => {
            memory.reset();
            setAction(null);
          }}
        />
      )}
      {body}
      <NewEntryDialog spaceId={space.id} open={picking} onOpenChange={setPicking} />
      <PlaylistImportDialog spaceId={space.id} open={importing} onOpenChange={setImporting} />
      <VideoImportDialog
        spaceId={space.id}
        open={importingVideo}
        onOpenChange={setImportingVideo}
      />
      <NotebookExportDialog space={space} open={exporting} onOpenChange={setExporting} />
      <NewSkillDialog
        kind={kind}
        spaceId={space.id}
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          setCreating(false);
          void navigate(kind === 'goal' ? `/fiches/${id}` : `${spacePath}?competence=${id}`);
        }}
      />
      {openSkill && (
        <SkillPanel skillId={openSkill} spaceId={space.id} onClose={() => leave(spacePath)} />
      )}
    </>
  );
}
