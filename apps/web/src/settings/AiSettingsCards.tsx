import {
  AI_PROFILE_MAX,
  profileFromSkills,
  type AiSettings,
  type AiTestResponse,
  type AiUsageToday,
  type EntryType,
  type ValidationMode,
  type ValidationPolicy,
} from '@damdipedia/shared';
import { useState } from 'react';
import { Card, CardTitle, LoadError, Loading, Problem, TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Checkbox, NativeSelect, Textarea } from '@/components/ui/form-controls';
import {
  useAiProfileNotes,
  useAiSettings,
  useAiUsageToday,
  useSaveAiProfileNotes,
  useSaveAiSettings,
  useSkills,
  useSpaces,
  useTypes,
} from '@/data/queries';
import { ApiError } from '@/lib/api';
import { useServices } from '@/services';
import { settingsText } from '@/texts/app';
import { apiErrorsText, describeError } from '@/texts/errors';

/** The AI settings (spec 8.4 and 8.7): what it knows of the user, what it does alone, its use. */
export function AiSettingsCards() {
  return (
    <>
      <AiProfileCard />
      <ValidationCard />
      <AiUsageCard />
    </>
  );
}

function AiProfileCard() {
  const profile = useAiProfileNotes();
  return (
    <Card labelledBy="ia-profil">
      <CardTitle id="ia-profil">{settingsText.aiProfile}</CardTitle>
      <p className="text-muted-foreground">{settingsText.aiProfileIntro}</p>
      {profile.isPending && <Loading />}
      {profile.isError && (
        <LoadError error={profile.error} onRetry={() => void profile.refetch()} />
      )}
      <ProfileLevels />
      {profile.isSuccess && <AiProfileForm saved={profile.data} />}
    </Card>
  );
}

/** The part of the profile the app writes from the levels (spec 8.7): shown, not edited. */
function ProfileLevels() {
  const spaces = useSpaces();
  const skills = useSkills();
  if (!spaces.data || !skills.data) return null;
  const levels = profileFromSkills(spaces.data, skills.data);
  if (levels === '') return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-extrabold text-sidebar-foreground">{settingsText.aiProfileLevels}</h3>
      <p className="text-[15px] text-muted-foreground">{settingsText.aiProfileLevelsHint}</p>
      <p className="rounded-xl border-2 border-border p-4 whitespace-pre-line">{levels}</p>
    </div>
  );
}

function AiProfileForm({ saved }: { saved: string }) {
  const save = useSaveAiProfileNotes();
  const [notes, setNotes] = useState(saved);
  const changed = notes !== saved;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) save.mutate(notes);
      }}
    >
      <label htmlFor="ia-notes" className="sr-only">
        {settingsText.aiProfileLabel}
      </label>
      <Textarea
        id="ia-notes"
        rows={4}
        maxLength={AI_PROFILE_MAX}
        placeholder={settingsText.aiProfilePlaceholder}
        value={notes}
        aria-describedby="ia-notes-count"
        onChange={(event) => {
          setNotes(event.target.value);
          save.reset();
        }}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" variant="outline" disabled={!changed || save.isPending}>
          {save.isPending ? settingsText.saving : settingsText.save}
        </Button>
        <span role="status" className="text-sm font-bold text-muted-foreground">
          {save.isSuccess && !changed ? settingsText.saved : ''}
        </span>
        <span id="ia-notes-count" className="ml-auto text-sm text-muted-foreground">
          {settingsText.aiProfileCount(notes.length, AI_PROFILE_MAX)}
        </span>
      </div>
      {save.isError && <Problem>{describeError(save.error)}</Problem>}
    </form>
  );
}

function ModeSelect({
  id,
  label,
  icon,
  value,
  onChange,
}: {
  id: string;
  label: string;
  icon?: string | null;
  value: ValidationMode;
  onChange: (mode: ValidationMode) => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <label htmlFor={id} className="flex min-w-0 items-center gap-2 font-bold">
        {icon !== undefined && (
          <TypeIcon icon={icon} className="size-[18px] shrink-0 text-muted-foreground" />
        )}
        <span className="truncate">{label}</span>
      </label>
      <NativeSelect
        id={id}
        className="w-auto min-w-44"
        value={value}
        onChange={(event) => onChange(event.target.value as ValidationMode)}
      >
        <option value="confirm">{settingsText.modes.confirm}</option>
        <option value="auto">{settingsText.modes.auto}</option>
      </NativeSelect>
    </li>
  );
}

function ValidationCard() {
  const settings = useAiSettings();
  const types = useTypes();
  return (
    <Card labelledBy="ia-validation">
      <CardTitle id="ia-validation">{settingsText.validation}</CardTitle>
      <p className="text-muted-foreground">{settingsText.validationIntro}</p>
      {(settings.isPending || types.isPending) && <Loading />}
      {settings.isError && (
        <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
      )}
      {types.isError && <LoadError error={types.error} onRetry={() => void types.refetch()} />}
      {settings.isSuccess && types.isSuccess && (
        <ValidationForm
          settings={settings.data}
          // Sessions and the other system types have their own screens.
          types={types.data.filter((type) => type.system_kind === null)}
        />
      )}
    </Card>
  );
}

function ValidationForm({ settings, types }: { settings: AiSettings; types: EntryType[] }) {
  const save = useSaveAiSettings();
  const { validation, ai } = settings;

  function setPolicy(patch: Partial<ValidationPolicy>) {
    save.mutate({ validation: { ...validation, ...patch } });
  }

  function setRewrite(typeId: string, mode: ValidationMode) {
    setPolicy({ rewrite_entry: { ...validation.rewrite_entry, [typeId]: mode } });
  }

  function setEnrich(typeId: string, on: boolean) {
    const off = ai.enrich_off.filter((id) => id !== typeId);
    save.mutate({ ai: { ...ai, enrich_off: on ? off : [...off, typeId] } });
  }

  return (
    <>
      <ul className="flex flex-col gap-3">
        <ModeSelect
          id="ia-mode-create"
          label={settingsText.policyCreate}
          value={validation.create_entry}
          onChange={(mode) => setPolicy({ create_entry: mode })}
        />
        <ModeSelect
          id="ia-mode-update"
          label={settingsText.policyUpdate}
          value={validation.update_entry}
          onChange={(mode) => setPolicy({ update_entry: mode })}
        />
        <ModeSelect
          id="ia-mode-link"
          label={settingsText.policyLink}
          value={validation.link}
          onChange={(mode) => setPolicy({ link: mode })}
        />
      </ul>

      <h3 className="pt-2 font-extrabold text-sidebar-foreground">{settingsText.policyRewrite}</h3>
      {types.length === 0 ? (
        <p className="text-muted-foreground">{settingsText.noTypes}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {types.map((type) => (
            <ModeSelect
              key={type.id}
              id={`ia-mode-rewrite-${type.id}`}
              label={type.name}
              icon={type.icon}
              value={validation.rewrite_entry[type.id] ?? 'confirm'}
              onChange={(mode) => setRewrite(type.id, mode)}
            />
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">{settingsText.policyFixed}</p>

      <h3 className="pt-2 font-extrabold text-sidebar-foreground">{settingsText.enrich}</h3>
      <p className="text-muted-foreground">{settingsText.enrichIntro}</p>
      {types.length > 0 && (
        <ul className="flex flex-col gap-2">
          {types.map((type) => (
            <li key={type.id} className="flex items-center gap-3">
              <Checkbox
                id={`ia-enrich-${type.id}`}
                className="size-6"
                checked={!ai.enrich_off.includes(type.id)}
                onChange={(event) => setEnrich(type.id, event.target.checked)}
              />
              <label
                htmlFor={`ia-enrich-${type.id}`}
                className="flex min-w-0 items-center gap-2 font-bold"
              >
                <TypeIcon icon={type.icon} className="size-[18px] shrink-0 text-muted-foreground" />
                <span className="truncate">{type.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {save.isError && <Problem>{describeError(save.error)}</Problem>}
    </>
  );
}

const resetTime = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit' });

/** One line per feature as the user knows it: the two steps of a space creation make one. */
function usageLines(usage: AiUsageToday) {
  const lines = new Map<string, { label: string; calls: number; failed: number }>();
  for (const feature of usage.features) {
    const label = settingsText.features[feature.feature] ?? settingsText.otherFeature;
    const line = lines.get(label) ?? { label, calls: 0, failed: 0 };
    line.calls += feature.calls;
    line.failed += feature.failed;
    lines.set(label, line);
  }
  return [...lines.values()].sort((a, b) => b.calls - a.calls);
}

type AiTestState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; result: AiTestResponse }
  | { status: 'failed'; message: string };

function AiUsageCard() {
  const usage = useAiUsageToday();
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
    void usage.refetch();
  }

  const lines = usage.data ? usageLines(usage.data) : [];
  const total = lines.reduce((sum, line) => sum + line.calls, 0);

  return (
    <Card labelledBy="ia-usage">
      <CardTitle id="ia-usage">{settingsText.usage}</CardTitle>
      {usage.isPending && <Loading />}
      {usage.isError && <LoadError error={usage.error} onRetry={() => void usage.refetch()} />}
      {usage.isSuccess && (
        <>
          <p className="text-muted-foreground">
            {settingsText.usageIntro(resetTime.format(new Date(usage.data.resets_at)))}
          </p>
          {lines.length === 0 ? (
            <p>{settingsText.usageEmpty}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {lines.map((line) => (
                <li key={line.label} className="flex justify-between gap-4">
                  <span className="font-bold">{line.label}</span>
                  <span className="text-right text-muted-foreground">
                    {settingsText.usageCalls(line.calls)}
                    {line.failed > 0 && settingsText.usageFailed(line.failed)}
                  </span>
                </li>
              ))}
              {lines.length > 1 && (
                <li className="flex justify-between gap-4 border-t-2 border-border pt-1.5">
                  <span className="font-extrabold">{settingsText.usageTotal}</span>
                  <span className="font-bold">{settingsText.usageCalls(total)}</span>
                </li>
              )}
            </ul>
          )}
        </>
      )}
      <div className="flex flex-col gap-2 pt-2">
        <Button
          variant="outline"
          className="self-start"
          disabled={aiTest.status === 'running'}
          onClick={() => void runAiTest()}
        >
          {aiTest.status === 'running' ? settingsText.aiTesting : settingsText.aiTest}
        </Button>
        <p className="text-sm text-muted-foreground">{settingsText.aiTestHint}</p>
      </div>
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
