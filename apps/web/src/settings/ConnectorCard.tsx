import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Card, CardTitle, Problem } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatOnDay } from '@/lib/dates';
import type { ConnectorGrant } from '@/lib/connector';
import { useServices } from '@/services';
import { connectorText } from '@/texts/connector';

const GRANTS_KEY = ['connector-grants'];

/** « Connecteur Claude » (spec 9): the address to give Claude, and the accesses given. */
export function ConnectorCard() {
  const { connector } = useServices();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState<ConnectorGrant | null>(null);

  const grants = useQuery({ queryKey: GRANTS_KEY, queryFn: () => connector.listGrants() });
  const revoke = useMutation({
    mutationFn: (clientId: string) => connector.revokeGrant(clientId),
    onSuccess: async () => {
      setRevoking(null);
      await queryClient.invalidateQueries({ queryKey: GRANTS_KEY });
    },
  });

  async function copy() {
    await navigator.clipboard.writeText(connector.url);
    setCopied(true);
  }

  return (
    <Card labelledBy="connecteur">
      <CardTitle id="connecteur">{connectorText.title}</CardTitle>
      <p className="text-muted-foreground">{connectorText.intro}</p>
      <label htmlFor="connector-url" className="text-[15px] font-extrabold text-sidebar-foreground">
        {connectorText.urlLabel}
      </label>
      <Input
        id="connector-url"
        readOnly
        value={connector.url}
        onFocus={(event) => event.target.select()}
      />
      <Button variant="outline" className="self-start" onClick={() => void copy()}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? connectorText.copied : connectorText.copy}
      </Button>
      <p className="text-muted-foreground">{connectorText.howTo}</p>

      <h3 className="font-extrabold">{connectorText.grants}</h3>
      {grants.isError && (
        <Problem onRetry={() => void grants.refetch()}>{connectorText.grantsFailed}</Problem>
      )}
      {grants.data?.length === 0 && (
        <p className="text-muted-foreground">{connectorText.noGrant}</p>
      )}
      {grants.data && grants.data.length > 0 && (
        <ul className="flex flex-col gap-2">
          {grants.data.map((grant) => (
            <li key={grant.clientId} className="flex flex-wrap items-center gap-3">
              <span className="flex-1">
                <span className="font-bold">{grant.clientName}</span>{' '}
                <span className="text-muted-foreground">
                  {connectorText.grantedOn(formatOnDay(grant.grantedAt))}
                </span>
              </span>
              <Button variant="outline" size="sm" onClick={() => setRevoking(grant)}>
                {connectorText.revoke}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevoking(null);
            revoke.reset();
          }
        }}
        title={connectorText.revokeTitle(revoking?.clientName ?? 'Claude')}
        body={connectorText.revokeBody}
        confirmLabel={connectorText.revoke}
        busy={revoke.isPending}
        problem={revoke.isError ? connectorText.revokeFailed : undefined}
        onConfirm={() => {
          if (revoking) revoke.mutate(revoking.clientId);
        }}
      />
    </Card>
  );
}
