import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { Problem } from '../components/common';
import { FullScreenMessage } from '../components/FullScreenMessage';
import { Logo } from '../components/Logo';
import { Button } from '../components/ui/button';
import { useServices } from '../services';
import { connectorText } from '../texts/connector';

/**
 * The consent page of the OAuth server (spec 9): Claude asks to sign in to the account. The OAuth
 * server of Supabase Auth sends the browser here, signed in, with the request's id.
 */
export function ConsentPage() {
  const [params] = useSearchParams();
  const authorizationId = params.get('authorization_id') ?? '';
  const { connector } = useServices();

  const request = useQuery({
    queryKey: ['oauth-consent', authorizationId],
    queryFn: () => connector.consentRequest(authorizationId),
    enabled: authorizationId !== '',
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const decide = useMutation({
    mutationFn: (approve: boolean) => connector.decide(authorizationId, approve),
    onSuccess: (url) => connector.leave(url),
  });

  // Consent given before: back to Claude at once.
  const redirectUrl =
    request.data && 'redirectUrl' in request.data ? request.data.redirectUrl : null;
  useEffect(() => {
    if (redirectUrl) connector.leave(redirectUrl);
  }, [connector, redirectUrl]);

  if (authorizationId === '') {
    return (
      <FullScreenMessage title={connectorText.consentTitle('Claude')}>
        <Problem>{connectorText.missing}</Problem>
      </FullScreenMessage>
    );
  }
  if (request.isError) {
    return (
      <FullScreenMessage title={connectorText.consentTitle('Claude')}>
        <Problem>{connectorText.failed}</Problem>
      </FullScreenMessage>
    );
  }
  if (!request.data) return <FullScreenMessage title={connectorText.loading} />;
  if (redirectUrl || decide.isSuccess) return <FullScreenMessage title={connectorText.leaving} />;

  const details = request.data as Exclude<typeof request.data, { redirectUrl: string }>;
  const client = details.clientName || 'Claude';
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col gap-5 rounded-2xl border-2 border-border bg-card p-8">
        <Logo />
        <h1 className="text-[28px] font-extrabold">{connectorText.consentTitle(client)}</h1>
        <p>{connectorText.consentIntro(client)}</p>
        <ul className="flex list-disc flex-col gap-1 pl-6 text-muted-foreground">
          <li>{connectorText.canRead}</li>
          <li>{connectorText.canLog}</li>
          <li>{connectorText.canPropose}</li>
        </ul>
        <p className="text-muted-foreground">{connectorText.cannotDelete}</p>
        <p className="text-sm break-all text-muted-foreground">
          {connectorText.redirectTo} <span className="font-bold">{details.redirectUri}</span>
        </p>
        {decide.isError && <Problem>{connectorText.decideFailed}</Problem>}
        <div className="flex flex-col gap-3">
          <Button disabled={decide.isPending} onClick={() => decide.mutate(true)}>
            {decide.isPending ? connectorText.deciding : connectorText.approve}
          </Button>
          <Button
            variant="outline"
            disabled={decide.isPending}
            onClick={() => decide.mutate(false)}
          >
            {connectorText.deny}
          </Button>
        </div>
      </div>
    </main>
  );
}
