import { MonitorDown } from 'lucide-react';
import { Card, CardTitle } from '@/components/common';
import { Button } from '@/components/ui/button';
import { pwaText } from '@/texts/pwa';
import { install, usePwa } from './state';

/** Installing the app (spec 14): the browser's dialog when it offers one, otherwise the way to. */
export function InstallCard() {
  const { canInstall, installed } = usePwa();

  return (
    <Card labelledBy="application">
      <CardTitle id="application">{pwaText.title}</CardTitle>
      {installed ? (
        <p className="text-muted-foreground">{pwaText.installed}</p>
      ) : (
        <>
          <p className="text-muted-foreground">{pwaText.intro}</p>
          {canInstall ? (
            <Button variant="outline" className="self-start" onClick={() => void install()}>
              <MonitorDown aria-hidden="true" />
              {pwaText.install}
            </Button>
          ) : (
            <div className="flex flex-col gap-1 text-muted-foreground">
              <p>{pwaText.howTo}</p>
              <ul className="list-disc pl-5">
                {pwaText.hints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <p className="text-sm text-muted-foreground">{pwaText.version(__APP_VERSION__)}</p>
    </Card>
  );
}
