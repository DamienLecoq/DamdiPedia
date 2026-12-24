import {
  fieldValueProblem,
  formatDuration,
  isHttpUrl,
  parseDuration,
  RATING20,
  readFieldValue,
  type FieldDef,
  type FieldSource,
  type FieldValue,
} from '@damdipedia/shared';
import { ExternalLink, Globe } from 'lucide-react';
import { useState } from 'react';
import { NumberInput } from '@/components/NumberInput';
import { Stars } from '@/components/Stars';
import { Checkbox, NativeSelect, Textarea } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { formatDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { entriesText } from '@/texts/entries';
import { LinkDetails } from '@/links/LinkDetails';
import { EntryRefInput } from './EntryRefInput';

type Change = (value: FieldValue | undefined) => void;

function problemText(def: FieldDef, value: FieldValue | undefined, touched: boolean) {
  const bounded = def.kind === 'rating20' ? { ...def, ...RATING20 } : def;
  const problem = fieldValueProblem(bounded, value);
  switch (problem) {
    case null:
      return null;
    case 'required':
      return touched ? entriesText.problems.required : null;
    case 'below_min':
      return entriesText.problems.below_min(bounded.min ?? 0);
    case 'above_max':
      return entriesText.problems.above_max(bounded.max ?? 0);
    case 'not_a_url':
      return entriesText.problems.not_a_url;
  }
}

/**
 * The control of one field, by kind (spec 10.3). `raw` is the stored value, which may no longer
 * fit the field: it then reads as empty, and stays stored until the field is changed.
 */
export function FieldInput({
  def,
  raw,
  onChange,
  idPrefix = 'entry-field',
  entryId,
  source,
}: {
  def: FieldDef;
  raw: unknown;
  onChange: Change;
  /** The page the value was found on, when it comes from the web. */
  source?: FieldSource;
  /** Prefix of the ids, unique on the page: several entries' fields can be shown at once. */
  idPrefix?: string;
  /** The entry holding the field, when it exists: a link field never offers it. */
  entryId?: string;
}) {
  const id = `${idPrefix}-${def.key}`;
  const value = readFieldValue(def, raw);
  const [touched, setTouched] = useState(false);
  const [typedProblem, setTypedProblem] = useState<string | null>(null);
  const problem = typedProblem ?? problemText(def, value, touched);
  const describedBy = problem ? `${id}-problem` : undefined;

  const change: Change = (next) => {
    setTouched(true);
    onChange(next);
  };

  let control;
  switch (def.kind) {
    case 'text':
      control = (
        <Input
          id={id}
          aria-describedby={describedBy}
          value={typeof raw === 'string' ? raw : ''}
          onChange={(event) => change(event.target.value === '' ? undefined : event.target.value)}
          onBlur={() => setTouched(true)}
        />
      );
      break;
    case 'long_text':
      control = (
        <Textarea
          id={id}
          aria-describedby={describedBy}
          rows={3}
          className="field-sizing-content min-h-[52px]"
          value={typeof raw === 'string' ? raw : ''}
          onChange={(event) => change(event.target.value === '' ? undefined : event.target.value)}
          onBlur={() => setTouched(true)}
        />
      );
      break;
    case 'number':
    case 'rating20':
      control = (
        <div className="flex items-center gap-3">
          <NumberInput
            id={id}
            aria-describedby={describedBy}
            className="max-w-40"
            value={typeof value === 'number' ? value : undefined}
            onValueChange={change}
            onInvalidChange={(invalid) =>
              setTypedProblem(invalid ? entriesText.problems.not_a_number : null)
            }
          />
          <span className="font-bold text-muted-foreground">
            {def.kind === 'rating20' ? entriesText.outOf20 : def.unit}
          </span>
          {def.kind === 'rating20' && typeof value === 'number' && value >= 0 && value <= 20 && (
            <Stars value={value} className="[&_svg]:size-5" />
          )}
        </div>
      );
      break;
    case 'duration':
      control = (
        <DurationInput
          id={id}
          describedBy={describedBy}
          minutes={typeof value === 'number' ? value : undefined}
          onChange={change}
          onInvalidChange={(invalid) =>
            setTypedProblem(invalid ? entriesText.problems.not_a_duration : null)
          }
        />
      );
      break;
    case 'select':
    case 'status':
      control = (
        <NativeSelect
          id={id}
          aria-describedby={describedBy}
          className="max-w-80"
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => change(event.target.value === '' ? undefined : event.target.value)}
        >
          <option value="">{entriesText.noValue}</option>
          {(def.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      );
      break;
    case 'multi_select': {
      const selected = Array.isArray(value) ? value : [];
      control = (
        <div id={id} role="group" aria-labelledby={`${id}-label`} className="flex flex-wrap gap-2">
          {(def.options ?? []).map((option) => {
            const on = selected.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const next = on
                    ? selected.filter((item) => item !== option.value)
                    : [...selected, option.value];
                  change(next.length > 0 ? next : undefined);
                }}
                className={cn(
                  'min-h-10 rounded-full border-2 px-4 text-[14px] font-extrabold',
                  on
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border-strong text-sidebar-foreground hover:bg-secondary',
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      );
      break;
    }
    case 'date':
      control = (
        <Input
          id={id}
          type="date"
          aria-describedby={describedBy}
          className="max-w-56"
          value={typeof value === 'string' ? value.slice(0, 10) : ''}
          onChange={(event) => change(event.target.value || undefined)}
        />
      );
      break;
    case 'checkbox':
      control = (
        // As tall as the other inputs, so the box lines up with its label.
        <div className="flex items-center sm:min-h-[52px]">
          <Checkbox
            id={id}
            className="size-6"
            checked={value === true}
            onChange={(event) => change(event.target.checked)}
          />
        </div>
      );
      break;
    case 'url':
    case 'youtube':
    case 'github_repo':
    case 'notebook_link': {
      const text = typeof raw === 'string' ? raw : '';
      const detailed = (def.kind === 'youtube' || def.kind === 'github_repo') && isHttpUrl(text);
      control = (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Input
              id={id}
              type="url"
              inputMode="url"
              placeholder="https://"
              aria-describedby={describedBy}
              value={text}
              onChange={(event) =>
                change(event.target.value.trim() === '' ? undefined : event.target.value.trim())
              }
              onBlur={() => setTouched(true)}
            />
            {isHttpUrl(text) && (
              <a
                href={text}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={entriesText.openLink}
                title={entriesText.openLink}
                className="flex size-11 shrink-0 items-center justify-center rounded-xl text-info hover:bg-secondary"
              >
                <ExternalLink aria-hidden="true" className="size-5" />
              </a>
            )}
          </div>
          {detailed && <LinkDetails kind={def.kind as 'youtube' | 'github_repo'} url={text} />}
        </div>
      );
      break;
    }
    case 'entry_ref':
      control = (
        <EntryRefInput
          id={id}
          def={def}
          value={typeof value === 'string' ? value : undefined}
          entryId={entryId}
          describedBy={describedBy}
          onChange={change}
        />
      );
      break;
    // Chords and strum patterns of step 6, lot 2: no longer proposed, their values stay as text.
    case 'chords':
    case 'strum':
      control = (
        <Input
          id={id}
          aria-describedby={describedBy}
          value={typeof raw === 'string' ? raw : ''}
          onChange={(event) =>
            change(event.target.value.trim() === '' ? undefined : event.target.value)
          }
        />
      );
      break;
    default:
      control = <p className="text-sm text-muted-foreground">{entriesText.unavailableKind}</p>;
  }

  return (
    <div className="grid gap-2 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-4">
      <label
        id={`${id}-label`}
        htmlFor={id}
        className="pt-1 text-[15px] font-extrabold text-sidebar-foreground sm:pt-3.5"
      >
        {def.label}
      </label>
      <div className="flex min-w-0 flex-col gap-1.5">
        {control}
        {source && <SourceLink source={source} />}
        {problem && (
          <p id={`${id}-problem`} aria-live="polite" className="text-sm font-bold text-destructive">
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}

/** Where a value found on the web comes from: its site, the whole address and the day on hover. */
function SourceLink({ source }: { source: FieldSource }) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noreferrer"
      title={entriesText.fieldSourceTitle(
        source.url,
        source.date ? formatDay(`${source.date}T12:00:00`) : null,
      )}
      className="inline-flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-foreground hover:underline"
    >
      <Globe aria-hidden="true" className="size-3.5" />
      {entriesText.fieldSource(new URL(source.url).hostname.replace(/^www\./, ''))}
    </a>
  );
}

function DurationInput({
  id,
  describedBy,
  minutes,
  onChange,
  onInvalidChange,
}: {
  id: string;
  describedBy?: string;
  minutes: number | undefined;
  onChange: Change;
  onInvalidChange: (invalid: boolean) => void;
}) {
  const [text, setText] = useState(minutes === undefined ? '' : formatDuration(minutes));

  return (
    <Input
      id={id}
      aria-describedby={describedBy}
      className="max-w-40"
      autoComplete="off"
      placeholder={`45 ${entriesText.minutes}`}
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const parsed = parseDuration(next);
        const invalid = next.trim() !== '' && parsed === null;
        onInvalidChange(invalid);
        if (!invalid) onChange(parsed ?? undefined);
      }}
      onBlur={() => {
        const parsed = parseDuration(text);
        if (parsed !== null) setText(formatDuration(parsed));
      }}
    />
  );
}
