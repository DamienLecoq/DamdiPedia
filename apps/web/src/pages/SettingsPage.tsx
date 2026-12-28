import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { ActionsCard } from '../actions/ActionsCard';
import { AutomationsCard } from '../automations/AutomationsCard';
import { useAuth } from '../auth/auth-context';
import { Card, CardTitle, PageTitle, SpaceDot } from '../components/common';
import { Button } from '../components/ui/button';
import { buttonVariants } from '../components/ui/button-variants';
import { useSpaces } from '../data/queries';
import { useServices } from '../services';
import { AiSettingsCards } from '../settings/AiSettingsCards';
import { ConnectorCard } from '../settings/ConnectorCard';
import { GithubCard } from '../settings/GithubCard';
import { InstallCard } from '../pwa/InstallCard';
import { ExportCard } from '../settings/ExportCard';
import { NextStepCard } from '../settings/NextStepCard';
import { settingsText } from '../texts/app';

export function SettingsPage() {
  const auth = useAuth();
  const { supabase } = useServices();
  const email = auth.status === 'signed-in' ? auth.session.user.email : undefined;

  return (
    <>
      <PageTitle>{settingsText.title}</PageTitle>

      <Card labelledBy="compte">
        <CardTitle id="compte">{settingsText.account}</CardTitle>
        <p className="text-muted-foreground">
          {settingsText.signedInAs}{' '}
          <span className="font-bold text-foreground">{email ?? '—'}</span>
        </p>
        <Button
          variant="outline"
          className="self-start"
          onClick={() => void supabase.auth.signOut()}
        >
          {settingsText.signOut}
        </Button>
      </Card>

      <Card labelledBy="types">
        <CardTitle id="types">{settingsText.types}</CardTitle>
        <p className="text-muted-foreground">{settingsText.typesIntro}</p>
        <Link
          to="/reglages/types"
          className={buttonVariants({ variant: 'outline', className: 'self-start' })}
        >
          {settingsText.manageTypes}
        </Link>
      </Card>

      <InstallCard />
      <NextStepCard />
      <AiSettingsCards />
      <ActionsCard />
      <AutomationsCard />
      <ConnectorCard />
      <GithubCard />
      <ExportCard />
      <ArchivedSpaces />
    </>
  );
}

function ArchivedSpaces() {
  const spaces = useSpaces();
  const archived = (spaces.data ?? []).filter((space) => space.archived_at !== null);
  if (archived.length === 0) return null;

  return (
    <Card labelledBy="archives">
      <CardTitle id="archives">{settingsText.archivedSpaces}</CardTitle>
      <p className="text-muted-foreground">{settingsText.archivedIntro}</p>
      <ul className="flex flex-col gap-1">
        {archived.map((space) => (
          <li key={space.id}>
            <Link
              to={`/espaces/${space.id}/reglages`}
              className="flex min-h-11 items-center gap-3 rounded-xl px-2 font-bold hover:bg-secondary"
            >
              <SpaceDot color={space.color} />
              <span className="flex-1 truncate">{space.name}</span>
              <ChevronRight aria-hidden="true" className="size-5 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
