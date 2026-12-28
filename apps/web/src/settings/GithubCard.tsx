import { GITHUB_TOKEN_FORM, GITHUB_TOKENS_PAGE } from '@damdipedia/shared';
import { ExternalLink } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Card, CardTitle, Problem } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/input';
import { useGithubAccount, useRemoveGithubAccount, useSaveGithubToken } from '@/data/queries';
import { formatDay, formatOnDay } from '@/lib/dates';
import { githubText } from '@/texts/github';

/**
 * « GitHub » (step 10): the token that lets DamdiPedia read private repos. GitHub's own form,
 * filled in, then the token pasted here; the Worker checks it and keeps it encrypted. The app
 * only ever shows whose it is and until when it works.
 */
export function GithubCard() {
  const account = useGithubAccount();
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removed, setRemoved] = useState(false);
  const remove = useRemoveGithubAccount();
  // Read once, when the card is shown.
  const [now] = useState(() => Date.now());

  const linked = account.data ?? null;
  const expired = linked?.expires_at ? Date.parse(linked.expires_at) <= now : false;

  return (
    <Card labelledBy="github">
      <CardTitle id="github">{githubText.title}</CardTitle>
      {account.isError && (
        <Problem onRetry={() => void account.refetch()}>{githubText.loadFailed}</Problem>
      )}
      {linked && (
        <>
          <p>{githubText.linked(linked.login)}</p>
          {expired && linked.expires_at ? (
            <Problem>{githubText.expired(formatOnDay(linked.expires_at))}</Problem>
          ) : (
            <p className="text-muted-foreground">
              {linked.expires_at
                ? githubText.expires(formatDay(linked.expires_at))
                : githubText.noExpiry}
            </p>
          )}
          {!replacing && !expired && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setReplacing(true)}>
                {githubText.replace}
              </Button>
              <Button variant="ghost" onClick={() => setRemoving(true)}>
                {githubText.remove}
              </Button>
            </div>
          )}
          {expired && !replacing && (
            <Button variant="ghost" className="self-start" onClick={() => setRemoving(true)}>
              {githubText.remove}
            </Button>
          )}
        </>
      )}
      {removed && !linked && (
        <p className="text-muted-foreground">
          {githubText.removed}{' '}
          <a
            href={GITHUB_TOKENS_PAGE}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-primary underline-offset-4 hover:underline"
          >
            {githubText.tokensPage}
          </a>
          .
        </p>
      )}
      {account.isSuccess && (!linked || replacing || expired) && (
        <TokenForm
          showIntro={!linked}
          onSaved={() => {
            setReplacing(false);
            setRemoved(false);
          }}
          onCancel={replacing ? () => setReplacing(false) : undefined}
        />
      )}
      <ConfirmDialog
        open={removing}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(false);
            remove.reset();
          }
        }}
        title={githubText.removeTitle}
        body={githubText.removeBody}
        confirmLabel={githubText.remove}
        busy={remove.isPending}
        problem={remove.isError ? githubText.removeFailed : undefined}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              setRemoving(false);
              setReplacing(false);
              setRemoved(true);
            },
          })
        }
      />
    </Card>
  );
}

/** GitHub's form, filled in for DamdiPedia, then the token pasted and checked. */
function TokenForm({
  showIntro,
  onSaved,
  onCancel,
}: {
  showIntro: boolean;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const [token, setToken] = useState('');
  const save = useSaveGithubToken();

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = token.trim();
    if (value === '' || save.isPending) return;
    save.mutate(value, {
      onSuccess: () => {
        setToken('');
        onSaved();
      },
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {showIntro && <p className="text-muted-foreground">{githubText.intro}</p>}
      <ol className="flex list-decimal flex-col gap-2 pl-6">
        <li>
          {githubText.step1}{' '}
          <a
            href={GITHUB_TOKEN_FORM}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'outline', className: 'mt-2 flex w-fit' })}
          >
            <ExternalLink aria-hidden="true" />
            {githubText.openForm}
          </a>
        </li>
        <li>{githubText.step2}</li>
        <li>{githubText.step3}</li>
      </ol>
      <label htmlFor="github-token" className="text-[15px] font-extrabold text-sidebar-foreground">
        {githubText.tokenLabel}
      </label>
      <Input
        id="github-token"
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={token}
        onChange={(event) => {
          setToken(event.target.value);
          if (save.isError) save.reset();
        }}
      />
      {save.isError && <Problem>{save.error.message}</Problem>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={token.trim() === '' || save.isPending}>
          {save.isPending ? githubText.saving : githubText.save}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {githubText.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}
