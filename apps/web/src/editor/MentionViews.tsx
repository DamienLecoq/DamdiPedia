import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import type { SuggestionProps } from '@tiptap/suggestion';
import { useContext, useImperativeHandle, useState, type Ref } from 'react';
import { Link } from 'react-router';
import { TypeIcon } from '@/components/common';
import { useTypes } from '@/data/queries';
import type { EntrySummary } from '@/data/repo';
import { cn } from '@/lib/utils';
import { editorText, entriesText } from '@/texts/entries';
import { MentionTitlesContext } from './mention-titles';

export function MentionView({ node }: ReactNodeViewProps) {
  const { byId, loaded } = useContext(MentionTitlesContext);
  const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
  const known = byId.get(id.toLowerCase());
  const stored = typeof node.attrs.label === 'string' ? node.attrs.label : '';
  const label = (known ? known.title : stored) || entriesText.untitled;
  const gone = known ? known.deleted : loaded;

  return (
    <NodeViewWrapper as="span" className="mention" data-id={id}>
      {gone ? (
        <span className="mention-gone" title={editorText.mentionTrashed}>
          @{label}
        </span>
      ) : (
        <Link to={`/fiches/${id}`} className="mention-link">
          @{label}
        </Link>
      )}
    </NodeViewWrapper>
  );
}

export interface MentionItem {
  id: string;
  label: string;
}

export interface MentionListHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

export type MentionListProps = SuggestionProps<EntrySummary, MentionItem> & {
  ref?: Ref<MentionListHandle>;
};

/** The menu that opens on @: the entries whose title matches what follows, the latest first. */
export function MentionList({ items, command, ref }: MentionListProps) {
  const types = useTypes();
  const [chosen, setChosen] = useState(0);
  // Back to the first entry whenever the list changes (state reset during render).
  const [shownItems, setShownItems] = useState(items);
  if (shownItems !== items) {
    setShownItems(items);
    setChosen(0);
  }

  const pick = (index: number) => {
    const item = items[index];
    if (item) command({ id: item.id, label: item.title || entriesText.untitled });
  };

  useImperativeHandle(ref, () => ({
    onKeyDown(event) {
      if (items.length === 0) return false;
      if (event.key === 'ArrowDown') {
        setChosen((chosen + 1) % items.length);
        return true;
      }
      if (event.key === 'ArrowUp') {
        setChosen((chosen + items.length - 1) % items.length);
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        pick(chosen);
        return true;
      }
      return false;
    },
  }));

  return (
    <div
      role="listbox"
      aria-label={editorText.mentionMenu}
      className="flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-xl border-2 border-border-strong bg-popover p-1.5 text-popover-foreground shadow-lg"
    >
      {items.length === 0 ? (
        <p className="px-3 py-2 text-sm text-muted-foreground">{editorText.mentionNone}</p>
      ) : (
        items.map((item, index) => {
          const type = types.data?.find((candidate) => candidate.id === item.type_id);
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={index === chosen}
              // Keeps the focus in the editor: the mention goes where the caret is.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(index)}
              onMouseEnter={() => setChosen(index)}
              className={cn(
                'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-left',
                index === chosen && 'bg-accent',
              )}
            >
              <TypeIcon
                icon={type?.icon ?? null}
                className="size-[18px] shrink-0 text-muted-foreground"
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-bold">{item.title || entriesText.untitled}</span>
                {type && <span className="text-xs text-muted-foreground">{type.name}</span>}
              </span>
            </button>
          );
        })
      )}
    </div>
  );
}
