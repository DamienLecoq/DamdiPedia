import { Card, CardTitle, LoadError, Loading, Problem } from '@/components/common';
import { Checkbox } from '@/components/ui/form-controls';
import { useNextStepSettings, useSaveNextStepSettings } from '@/data/queries';
import { describeError } from '@/texts/errors';
import { nextStepText } from '@/texts/next-step';

/** Turns the next step on or off (spec 6.7), on « Aujourd'hui » and in the panels at once. */
export function NextStepCard() {
  const settings = useNextStepSettings();
  const save = useSaveNextStepSettings();

  return (
    <Card labelledBy="prochaine-etape">
      <CardTitle id="prochaine-etape">{nextStepText.settingsTitle}</CardTitle>
      <p className="text-muted-foreground">{nextStepText.settingsIntro}</p>
      {settings.isPending ? (
        <Loading />
      ) : settings.isError ? (
        <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <div className="flex items-center gap-3">
          <Checkbox
            id="next-step-show"
            className="size-6"
            checked={!settings.data.off}
            onChange={(event) => save.mutate({ ...settings.data, off: !event.target.checked })}
          />
          <label htmlFor="next-step-show" className="font-bold">
            {nextStepText.settingsShow}
          </label>
        </div>
      )}
      {save.isError && <Problem>{describeError(save.error)}</Problem>}
    </Card>
  );
}
