import { MEMORY_QUESTION_MAX, type EntryType } from '@damdipedia/shared';
import { ArrowRight, FileText, Sparkles } from 'lucide-react';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { Problem, TypeIcon } from '@/components/common';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useFindEntries, useMemoryAsk, useSearch, useTypes } from '@/data/queries';
import { cn } from '@/lib/utils';
import { useSettled } from '@/lib/useSettled';
import { paletteText, searchText } from '@/texts/app';
import { describeError } from '@/texts/errors';
import { memoryText } from '@/texts/memory';
import {
  resultFile,
  resultKey,
  resultPath,
  resultTitle,
  speaksToAi,
  waitsForNetwork,
} from './describe';
import { Highlighted } from './Highlighted';
import { MemoryAnswer } from './MemoryAnswer';

const PALETTE_LIMIT = 8;

/** Ctrl+K (Cmd+K on a Mac), from any screen, even while typing: opens or closes the palette. */
function isPaletteKey(event: globalThis.KeyboardEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'k'
  );
}

/**
 * The search palette (spec 10.5, P7): Ctrl+K, a few letters, Enter. Without anything typed, the
 * entries changed last; then the best results, the way to all of them, and the question to the
 * Memory (spec 6.3), first when what is typed is a question or a request.
 */
export function SearchPalette() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!isPaletteKey(event) || event.isComposing) return;
      // Before the browser (its own search bar) and the editor see it.
      event.preventDefault();
      event.stopPropagation();
      // Pressed again, it closes. Another window open over the page is not covered.
      setOpen((current) => !current && document.querySelector('[role="dialog"]') === null);
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        className="top-[10vh] translate-y-0 gap-0 p-0 sm:max-w-xl"
      >
        {/* Mounted while open: each opening starts afresh. */}
        <PaletteBody onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

interface Item {
  key: string;
  to?: string;
  title: string;
  type?: EntryType;
  excerpt?: string;
  /** Found in this file of the entry. */
  file?: string | null;
  seeAll?: boolean;
  /** Asks the Memory what is typed. */
  ask?: boolean;
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const types = useTypes().data ?? [];
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const typed = query.replace(/\s+/g, ' ').trim();
  const settled = useSettled(typed);
  const recent = useFindEntries('', '', typed === '');
  const found = useSearch(settled, { limit: PALETTE_LIMIT }, typed !== '');
  const awaited = typed !== '' && waitsForNetwork(found);
  const typeOf = (id: string) => types.find((type) => type.id === id);
  const toAll = `/chercher?q=${encodeURIComponent(typed)}`;
  const memory = useMemoryAsk();
  const question = typed.slice(0, MEMORY_QUESTION_MAX);
  const askItem: Item = { key: 'ask', title: memoryText.ask(question), ask: true };
  const askFirst = speaksToAi(typed);

  const items: Item[] =
    typed === ''
      ? (recent.data ?? []).map((entry) => ({
          key: entry.id,
          to: `/fiches/${entry.id}`,
          title: resultTitle(entry, typeOf(entry.type_id)),
          type: typeOf(entry.type_id),
        }))
      : [
          ...(askFirst ? [askItem] : []),
          ...(awaited ? [] : (found.data ?? [])).map((result) => {
            const type = typeOf(result.type_id);
            return {
              key: resultKey(result),
              to: resultPath(result),
              title: resultTitle(result, type),
              type,
              excerpt: result.excerpt,
              file: resultFile(result),
            };
          }),
          { key: 'all', to: toAll, title: paletteText.seeAll(typed), seeAll: true },
          ...(askFirst ? [] : [askItem]),
        ];
  const current = Math.min(active, items.length - 1);
  const optionId = (index: number) => `${listId}-option-${index}`;
  const loading = typed === '' ? recent.isPending : found.isPending;
  const error = typed === '' ? recent.error : found.error;

  useEffect(() => {
    document.getElementById(optionId(current))?.scrollIntoView?.({ block: 'nearest' });
  });

  function go(to: string) {
    onClose();
    void navigate(to);
  }

  function choose(item: Item) {
    if (item.ask) memory.ask(question, 'base');
    else if (item.to) go(item.to);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // Results not yet those of what is typed: all of them, on the search screen.
      const stale = typed !== '' && (settled !== typed || found.isPlaceholderData);
      const item = items[current];
      if (item?.ask) choose(item);
      else if (stale) go(toAll);
      else if (item) choose(item);
    }
  }

  const empty = !loading && items.length === 0;

  if (memory.state) {
    const { state } = memory;
    return (
      <div className="flex flex-col">
        <DialogTitle className="sr-only">{memoryText.title}</DialogTitle>
        <div className="max-h-[min(75vh,36rem)] overflow-y-auto p-5">
          <MemoryAnswer
            state={state}
            onWiden={() => memory.ask(state.question, 'base_general')}
            onRetry={() => memory.ask(state.question, state.mode)}
            onBack={memory.reset}
            onClose={onClose}
          />
        </div>
        <p className="hidden border-t-2 border-border px-6 py-3 text-sm text-muted-foreground sm:block">
          {memoryText.keys}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <DialogTitle className="sr-only">{paletteText.title}</DialogTitle>
      <input
        role="combobox"
        aria-label={paletteText.label}
        aria-expanded={items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={items.length > 0 ? optionId(current) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={paletteText.placeholder}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        className="h-16 w-full rounded-t-2xl border-b-2 border-border bg-transparent px-6 text-lg text-foreground outline-none placeholder:text-muted-foreground"
      />

      <div className="max-h-[min(60vh,28rem)] overflow-y-auto p-2">
        {error ? (
          <div className="p-3">
            <Problem>{describeError(error)}</Problem>
          </div>
        ) : empty ? (
          <p className="px-4 py-3 text-muted-foreground">{paletteText.noEntries}</p>
        ) : (
          <>
            <p className="px-4 pt-2 pb-1 text-sm font-extrabold text-muted-foreground">
              {typed === '' ? paletteText.recent : paletteText.results}
            </p>
            <ul
              id={listId}
              role="listbox"
              aria-label={typed === '' ? paletteText.recent : paletteText.results}
            >
              {(awaited || (typed !== '' && found.isSuccess && found.data.length === 0)) && (
                <li role="presentation" className="px-4 py-2 text-muted-foreground">
                  {awaited ? searchText.offline : paletteText.noResult}
                </li>
              )}
              {items.map((item, index) => (
                <li
                  key={item.key}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === current}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setActive(index)}
                  onClick={() => choose(item)}
                  className={cn(
                    'flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-4 py-2',
                    index === current && 'bg-accent',
                    (item.seeAll || item.ask) && 'text-primary',
                  )}
                >
                  {item.ask ? (
                    <Sparkles aria-hidden="true" className="size-5 shrink-0" />
                  ) : item.seeAll ? (
                    <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
                  ) : (
                    <TypeIcon
                      icon={item.type?.icon ?? null}
                      className="size-5 shrink-0 text-sidebar-foreground"
                    />
                  )}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-extrabold">{item.title}</span>
                    {item.file && (
                      <span className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-sidebar-foreground">
                        <FileText aria-hidden="true" className="size-4 shrink-0" />
                        <span className="truncate">{item.file}</span>
                      </span>
                    )}
                    {item.excerpt && (
                      <span className="truncate text-sm text-muted-foreground">
                        <Highlighted text={item.excerpt} />
                      </span>
                    )}
                  </span>
                  {item.type && (
                    <span className="shrink-0 text-sm text-muted-foreground">{item.type.name}</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <p className="hidden border-t-2 border-border px-6 py-3 text-sm text-muted-foreground sm:block">
        {paletteText.keys}
      </p>
    </div>
  );
}
