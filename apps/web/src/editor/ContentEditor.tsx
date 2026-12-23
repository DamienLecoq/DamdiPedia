import { docToText, mentionedIds, upgradeDoc } from '@damdipedia/shared';
import { getSchema, type JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Problem } from '@/components/common';
import { queryKeys, useEntryTitles } from '@/data/queries';
import { useServices } from '@/services';
import { editorText } from '@/texts/entries';
import { contentExtensions } from './extensions';
import { mentionExtension } from './mention';
import { MentionTitlesContext, type MentionTitles } from './mention-titles';
import { Toolbar } from './Toolbar';

const schema = getSchema(contentExtensions(editorText.placeholder));

type Change = (doc: JSONContent, text: string) => void;

/**
 * The stored content as the editor opens it: null for nothing yet. A document this version cannot
 * read (written by a newer one) is not opened: the editor would drop it and save over it. Song
 * grids of step 6, lot 2 open as sections blocks.
 */
function readContent(stored: unknown): JSONContent | null | 'unreadable' {
  if (stored === null || stored === undefined) return null;
  const value = upgradeDoc(stored);
  try {
    const node = schema.nodeFromJSON(value);
    if (node.type !== schema.topNodeType) return 'unreadable';
    if (node.childCount === 0) return null;
    node.check();
    return value;
  } catch {
    return 'unreadable';
  }
}

/** How long the entries found for the @ menu are reused while typing. */
const FOUND_STALE_MS = 15_000;

/**
 * The block editor of an entry. Loaded on demand: the rest of the app does not carry Tiptap.
 * `onChange` receives the document and its plain text (for search).
 */
export default function ContentEditor({
  entryId,
  initialContent,
  onChange,
}: {
  /** The entry being edited: the @ menu does not offer it. */
  entryId: string;
  initialContent: unknown;
  onChange: Change;
}) {
  const [content] = useState(() => readContent(initialContent));
  if (content === 'unreadable') {
    return <Problem onRetry={() => window.location.reload()}>{editorText.unreadable}</Problem>;
  }
  return <BlockEditor entryId={entryId} content={content} onChange={onChange} />;
}

function BlockEditor({
  entryId,
  content,
  onChange,
}: {
  entryId: string;
  content: JSONContent | null;
  onChange: Change;
}) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  // Tiptap keeps the first callbacks it receives: the latest onChange is read through a ref.
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  });
  // The editor lives as long as the entry is open: the entry, the repo and the cache stay.
  const [editorExtensions] = useState(() =>
    contentExtensions(
      editorText.placeholder,
      mentionExtension((query) =>
        queryClient.fetchQuery({
          queryKey: queryKeys.foundEntries(query.trim(), entryId, ''),
          queryFn: () => repo.findEntries(query.trim(), { exclude: entryId, limit: 8 }),
          staleTime: FOUND_STALE_MS,
        }),
      ),
    ),
  );
  // The entries the content mentions: they show with their current title.
  const [mentioned, setMentioned] = useState(() => mentionedIds(content));
  const titles = useEntryTitles(mentioned);
  const mentionTitles = useMemo<MentionTitles>(
    () => ({
      byId: new Map((titles.data ?? []).map((title) => [title.id.toLowerCase(), title])),
      loaded: titles.isSuccess && !titles.isPlaceholderData,
    }),
    [titles.data, titles.isSuccess, titles.isPlaceholderData],
  );

  const editor = useEditor({
    extensions: editorExtensions,
    content,
    editorProps: {
      attributes: {
        class: 'entry-content',
        'aria-label': editorText.label,
        'aria-multiline': 'true',
        role: 'textbox',
      },
    },
    onUpdate: ({ editor: current }) => {
      const doc = current.getJSON();
      onChangeRef.current(doc, docToText(doc));
      const ids = mentionedIds(doc);
      setMentioned((was) => (ids.join() === was.join() ? was : ids));
    },
  });

  return (
    <div className="rounded-2xl border-2 border-border bg-card">
      <Toolbar editor={editor} />
      <MentionTitlesContext value={mentionTitles}>
        <EditorContent editor={editor} className="px-6 py-5" />
      </MentionTitlesContext>
    </div>
  );
}
