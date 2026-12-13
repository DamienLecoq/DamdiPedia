import { FullScreenMessage } from './FullScreenMessage';

export function ConfigErrorScreen({ problems }: { problems: readonly string[] }) {
  return (
    <FullScreenMessage title="Configuration manquante">
      <p className="text-muted-foreground">
        L’application ne peut pas démarrer : ces variables sont absentes ou invalides.
      </p>
      <ul className="flex flex-col gap-2">
        {problems.map((name) => (
          <li
            key={name}
            className="rounded-lg border-2 border-destructive-border bg-destructive-surface px-3 py-2 font-mono text-sm text-destructive"
          >
            {name}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        En local, copie <code>apps/web/.env.example</code> vers <code>apps/web/.env.local</code> et
        remplis les valeurs. En production, ce sont les variables GitHub Actions (voir{' '}
        <code>docs/setup.md</code>).
      </p>
    </FullScreenMessage>
  );
}
