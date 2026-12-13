import type { AiTestResponse } from '@damdipedia/shared';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/auth-context';
import { Card, CardTitle, PageTitle, Problem, SpaceDot } from '../components/common';
import { Button } from '../components/ui/button';
import { buttonVariants } from '../components/ui/button-variants';
import { useSpaces } from '../data/queries';
import { ApiError } from '../lib/api';
import { useServices } from '../services';
import { settingsText } from '../texts/app';
import { apiErrorsText } from '../texts/errors';

type AiTestState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; result: AiTestResponse }
  | { status: 'failed'; message: string };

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

      <ArchivedSpaces />
      <AiTestCard />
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

function AiTestCard() {
  const { api } = useServices();
  const [aiTest, setAiTest] = useState<AiTestState>({ status: 'idle' });

  async function runAiTest() {
    setAiTest({ status: 'running' });
    try {
      setAiTest({ status: 'done', result: await api.aiTest() });
    } catch (error) {
      const message = error instanceof ApiError ? error.message : apiErrorsText.unknown;
      setAiTest({ status: 'failed', message });
    }
  }

  return (
    <Card labelledBy="ia">
      <CardTitle id="ia">{settingsText.ai}</CardTitle>
      <p className="text-muted-foreground">{settingsText.aiIntro}</p>
      <Button
        variant="outline"
        className="self-start"
        disabled={aiTest.status === 'running'}
        onClick={() => void runAiTest()}
      >
        {aiTest.status === 'running' ? settingsText.aiTesting : settingsText.aiTest}
      </Button>
      <div role="status">
        {aiTest.status === 'done' && (
          <div className="rounded-xl border-2 border-[#2c5a3a] bg-[#14261b] p-4">
            <p>{aiTest.result.text}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {settingsText.aiModel} {aiTest.result.model}
            </p>
          </div>
        )}
      </div>
      {aiTest.status === 'failed' && <Problem>{aiTest.message}</Problem>}
    </Card>
  );
}
