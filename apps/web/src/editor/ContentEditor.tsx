import { docToText } from '@damdipedia/shared';
import { getSchema, type JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Problem } from '@/components/common';
import { editorText } from '@/texts/entries';
import { contentExtensions } from './extensions';
import { Toolbar } from './Toolbar';

const extensions = contentExtensions(editorText.placeholder);
const schema = getSchema(extensions);

type Change = (doc: JSONContent, text: string) => void;

/**
 * The stored content as the editor opens it: null for nothing yet. A document this version cannot
 * read (written by a newer one) is not opened: the editor would drop it and save over it.
 */
function readContent(value: unknown): JSONContent | null | 'unreadable' {
  if (value === null || value === undefined) return null;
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

/**
 * The block editor of an entry. Loaded on demand: the rest of the app does not carry Tiptap.
 * `onChange` receives the document and its plain text (for search).
 */
export default function ContentEditor({
  initialContent,
  onChange,
}: {
  initialContent: unknown;
  onChange: Change;
}) {
  const [content] = useState(() => readContent(initialContent));
  if (content === 'unreadable') {
    return <Problem onRetry={() => window.location.reload()}>{editorText.unreadable}</Problem>;
  }
  return <BlockEditor content={content} onChange={onChange} />;
}

function BlockEditor({ content, onChange }: { content: JSONContent | null; onChange: Change }) {
  // Tiptap keeps the first callbacks it receives: the latest onChange is read through a ref.
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  });

  const editor = useEditor({
    extensions,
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
    },
  });

  return (
    <div className="rounded-2xl border-2 border-border bg-card">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} className="px-6 py-5" />
    </div>
  );
}
