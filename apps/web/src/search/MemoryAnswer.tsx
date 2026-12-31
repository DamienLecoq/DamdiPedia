import type { MemorySource } from '@damdipedia/shared';
import { ArrowLeft, CalendarDays, Check, FileText, LoaderCircle, Video } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import type { MemoryAnswer as Answer } from '@/data/queries';
import { ApiError } from '@/lib/api';
import { formatFullDay } from '@/lib/dates';
import { describeError } from '@/texts/errors';
import { memoryText } from '@/texts/memory';
import { transcriptsText } from '@/texts/transcripts';
import { resultPath } from './describe';

/**
 * The Memory's answer in the palette (spec 6.3, 8.6): what it does as it goes, then the answer
 * with its sources as chips that open the entry, the page of the file or the day. An answer from the
 * base only says so, and can be widened to general knowledge.
 */
export function MemoryAnswer({
  state,
  onWiden,
  onRetry,
  onBack,
  onClose,
}: {
  state: Answer;
  onWiden: () => void;
  onRetry: () => void;
  onBack: () => void;
  /** Closes the palette: a source was opened. */
  onClose: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label={memoryText.back}>
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Button>
        <p className="min-w-0 flex-1 pt-2 text-lg font-extrabold break-words">{state.question}</p>
      </div>

      <MemorySteps state={state} />

      {state.status === 'error' && (
        <Problem onRetry={onRetry}>
          {state.error instanceof ApiError ? state.error.message : describeError(state.error)}
        </Problem>
      )}

      {state.answer !== null && (
        <section aria-label={memoryText.answer} className="flex flex-col gap-3">
          <ModeBadge state={state} />
          <AnswerText text={state.answer} sources={state.sources} onOpen={onClose} />
          {state.mode === 'base' && <Widen onWiden={onWiden} />}
        </section>
      )}
    </div>
  );
}

/** Where the answer comes from: the base only, or with general knowledge. */
export function ModeBadge({ state }: { state: Answer }) {
  return (
    <span className="self-start rounded-full bg-secondary px-3 py-1 text-sm font-bold">
      {state.mode === 'base' ? memoryText.modeBase : memoryText.modeGeneral}
    </span>
  );
}

/** Asks again, general knowledge allowed. */
export function Widen({ onWiden }: { onWiden: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2 border-t-2 border-border pt-3">
      <p className="text-sm text-muted-foreground">{memoryText.widenHint}</p>
      <Button variant="outline" size="sm" onClick={onWiden}>
        {memoryText.widen}
      </Button>
    </div>
  );
}

/** What the Memory does, as it goes. */
export function MemorySteps({ state }: { state: Answer }) {
  const asking = state.status === 'asking';
  return (
    <ol aria-label={memoryText.steps} className="flex flex-col gap-1.5 text-muted-foreground">
      {state.steps.map((step, index) => {
        const current = asking && index === state.steps.length - 1;
        return (
          <li key={index} className="flex items-center gap-2.5">
            {current ? (
              <LoaderCircle
                aria-hidden="true"
                className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Check aria-hidden="true" className="size-4 shrink-0" />
            )}
            <span>{step}</span>
          </li>
        );
      })}
      {asking && state.steps.length === 0 && (
        <li className="flex items-center gap-2.5">
          <LoaderCircle
            aria-hidden="true"
            className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
          />
          <span>{memoryText.starting}</span>
        </li>
      )}
    </ol>
  );
}

const CITATION = /(\[\[[epmd]\d+\]\])/;
const BULLET = /^[-*•]\s+/;

/** Paragraphs and lists of the answer, its citations as chips. */
export function AnswerText({
  text,
  sources,
  onOpen,
}: {
  text: string;
  sources: Record<string, MemorySource>;
  onOpen: () => void;
}) {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const blocks: Array<{ list: boolean; lines: string[] }> = [];
  for (const line of lines) {
    const list = BULLET.test(line);
    const last = blocks.at(-1);
    if (list && last?.list) last.lines.push(line.replace(BULLET, ''));
    else blocks.push({ list, lines: [list ? line.replace(BULLET, '') : line] });
  }
  const inline = (line: string) => <Inline line={line} sources={sources} onOpen={onOpen} />;
  return (
    <div className="flex flex-col gap-2 leading-relaxed">
      {blocks.map((block, index) =>
        block.list ? (
          <ul key={index} className="flex list-disc flex-col gap-1 pl-6">
            {block.lines.map((line, lineIndex) => (
              <li key={lineIndex}>{inline(line)}</li>
            ))}
          </ul>
        ) : (
          <p key={index}>{inline(block.lines[0] ?? '')}</p>
        ),
      )}
    </div>
  );
}

/** What a chip says: the title of an entry, a page, a moment of a recording, a day. */
function sourceLabel(source: MemorySource): string {
  switch (source.kind) {
    case 'day':
      return formatFullDay(source.day);
    case 'page':
      return memoryText.page(source.title, source.page, source.slide === true);
    case 'moment':
      return transcriptsText.moment(source.title, source.start_s ?? 0);
    default:
      return source.title;
  }
}

function sourcePath(source: MemorySource): string {
  return source.kind === 'day'
    ? `/calendrier?jour=${source.day}`
    : resultPath({ ...source, file_name: null, file_kind: null });
}

function Inline({
  line,
  sources,
  onOpen,
}: {
  line: string;
  sources: Record<string, MemorySource>;
  onOpen: () => void;
}) {
  const parts: ReactNode[] = line.split(CITATION).map((part, index) => {
    const ref = /^\[\[([epmd]\d+)\]\]$/.exec(part)?.[1];
    if (ref === undefined) return <Bold key={index} text={part} />;
    const source = sources[ref];
    if (!source) return null;
    return (
      <Link
        key={index}
        to={sourcePath(source)}
        onClick={onOpen}
        className="mx-0.5 inline-flex max-w-[16rem] items-center gap-1 rounded-full border-2 border-border px-2.5 align-middle text-sm font-bold text-info hover:bg-secondary"
      >
        {source.kind === 'page' && <FileText aria-hidden="true" className="size-3.5 shrink-0" />}
        {source.kind === 'moment' && <Video aria-hidden="true" className="size-3.5 shrink-0" />}
        {source.kind === 'day' && <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />}
        <span className="truncate">{sourceLabel(source)}</span>
      </Link>
    );
  });
  return <>{parts}</>;
}

/** **bold** written by the AI. */
function Bold({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/\*\*(.+?)\*\*/)
        .map((part, index) => (index % 2 === 1 ? <strong key={index}>{part}</strong> : part))}
    </>
  );
}
