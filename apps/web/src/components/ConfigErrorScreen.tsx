import { configText } from '../texts/app';
import { FullScreenMessage } from './FullScreenMessage';

export function ConfigErrorScreen({ problems }: { problems: readonly string[] }) {
  return (
    <FullScreenMessage title={configText.title}>
      <p className="text-muted-foreground">{configText.intro}</p>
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
        {configText.localHelp} <code>apps/web/.env.example</code> {configText.localHelpTo}{' '}
        <code>apps/web/.env.local</code> {configText.localHelpEnd} <code>docs/setup.md</code>).
      </p>
    </FullScreenMessage>
  );
}
