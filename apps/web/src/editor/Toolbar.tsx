import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  Info,
  Italic,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Table,
  Undo2,
  type LucideIcon,
  Plus,
} from 'lucide-react';
import { BLOCK_KINDS } from '@damdipedia/shared';
import { starterBlock } from '@/blocks/starter';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { editorText } from '@/texts/entries';
import { blocksText } from '@/texts/blocks';

function ToolButton({
  label,
  icon: Icon,
  active,
  disabled,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      // Keeps the selection in the text while clicking.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        'flex size-9 items-center justify-center rounded-lg text-sidebar-foreground hover:bg-secondary disabled:opacity-40',
        active && 'bg-accent text-accent-foreground hover:bg-accent',
      )}
    >
      <Icon aria-hidden="true" className="size-[18px]" />
    </button>
  );
}

function TextButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="min-h-9 rounded-lg border-2 border-border-strong px-3 text-[13px] font-extrabold text-sidebar-foreground hover:bg-secondary"
    >
      {label}
    </button>
  );
}

function Separator() {
  return <span aria-hidden="true" className="mx-0.5 h-6 w-0.5 bg-border" />;
}

/**
 * One menu for the general blocks (spec 10.4), instead of a button per block: the blocks of a type
 * usually come from its template; this adds one by hand.
 */
function AddBlockMenu({
  editor,
  monospaceDisabled,
}: {
  editor: Editor;
  monospaceDisabled: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          className="flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-extrabold text-sidebar-foreground hover:bg-secondary"
        >
          <Plus aria-hidden="true" className="size-[18px]" />
          {blocksText.addBlock}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" onCloseAutoFocus={(event) => event.preventDefault()}>
        {BLOCK_KINDS.map((kind) => (
          <DropdownMenuItem
            key={kind}
            onSelect={() => editor.chain().focus().insertConfigBlock(starterBlock(kind)).run()}
          >
            <span className="flex flex-col">
              <span className="font-extrabold">{blocksText.kinds[kind]}</span>
              <span className="text-sm text-muted-foreground">{blocksText.kindHints[kind]}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={monospaceDisabled}
          onSelect={() => editor.chain().focus().insertTablature().run()}
        >
          <span className="flex flex-col">
            <span className="font-extrabold">{blocksText.monospace}</span>
            <span className="text-sm text-muted-foreground">{blocksText.monospaceHint}</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      h2: current.isActive('heading', { level: 2 }),
      h3: current.isActive('heading', { level: 3 }),
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      strike: current.isActive('strike'),
      code: current.isActive('code'),
      bulletList: current.isActive('bulletList'),
      orderedList: current.isActive('orderedList'),
      taskList: current.isActive('taskList'),
      blockquote: current.isActive('blockquote'),
      callout: current.isActive('callout'),
      codeBlock: current.isActive('codeBlock'),
      tablature: current.isActive('tablature'),
      table: current.isActive('table'),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();

  return (
    <div className="sticky top-0 z-10 rounded-t-2xl border-b-2 border-border bg-card">
      <div
        role="toolbar"
        aria-label={editorText.toolbar}
        className="flex flex-wrap items-center gap-0.5 px-2 py-2"
      >
        <ToolButton
          label={editorText.heading2}
          icon={Heading2}
          active={state.h2}
          onClick={() => chain().toggleHeading({ level: 2 }).run()}
        />
        <ToolButton
          label={editorText.heading3}
          icon={Heading3}
          active={state.h3}
          onClick={() => chain().toggleHeading({ level: 3 }).run()}
        />
        <Separator />
        <ToolButton
          label={editorText.bold}
          icon={Bold}
          active={state.bold}
          onClick={() => chain().toggleBold().run()}
        />
        <ToolButton
          label={editorText.italic}
          icon={Italic}
          active={state.italic}
          onClick={() => chain().toggleItalic().run()}
        />
        <ToolButton
          label={editorText.strike}
          icon={Strikethrough}
          active={state.strike}
          onClick={() => chain().toggleStrike().run()}
        />
        <ToolButton
          label={editorText.code}
          icon={Code}
          active={state.code}
          onClick={() => chain().toggleCode().run()}
        />
        <Separator />
        <ToolButton
          label={editorText.bulletList}
          icon={List}
          active={state.bulletList}
          onClick={() => chain().toggleBulletList().run()}
        />
        <ToolButton
          label={editorText.orderedList}
          icon={ListOrdered}
          active={state.orderedList}
          onClick={() => chain().toggleOrderedList().run()}
        />
        <ToolButton
          label={editorText.taskList}
          icon={ListTodo}
          active={state.taskList}
          onClick={() => chain().toggleTaskList().run()}
        />
        <Separator />
        <ToolButton
          label={editorText.blockquote}
          icon={Quote}
          active={state.blockquote}
          onClick={() => chain().toggleBlockquote().run()}
        />
        <ToolButton
          label={editorText.callout}
          icon={Info}
          active={state.callout}
          onClick={() => chain().toggleCallout().run()}
        />
        <ToolButton
          label={editorText.codeBlock}
          icon={SquareCode}
          active={state.codeBlock}
          onClick={() => chain().toggleCodeBlock().run()}
        />
        <ToolButton
          label={editorText.table}
          icon={Table}
          active={state.table}
          disabled={state.table}
          onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        />
        <ToolButton
          label={editorText.divider}
          icon={Minus}
          onClick={() => chain().setHorizontalRule().run()}
        />
        <Separator />
        <AddBlockMenu editor={editor} monospaceDisabled={state.tablature} />
        <Separator />
        <ToolButton
          label={editorText.undo}
          icon={Undo2}
          disabled={!state.canUndo}
          onClick={() => chain().undo().run()}
        />
        <ToolButton
          label={editorText.redo}
          icon={Redo2}
          disabled={!state.canRedo}
          onClick={() => chain().redo().run()}
        />
      </div>
      {state.table && (
        <div
          role="group"
          aria-label={editorText.tableTools}
          className="flex flex-wrap gap-2 border-t-2 border-border px-3 py-2"
        >
          <TextButton label={editorText.addRow} onClick={() => chain().addRowAfter().run()} />
          <TextButton label={editorText.addColumn} onClick={() => chain().addColumnAfter().run()} />
          <TextButton label={editorText.deleteRow} onClick={() => chain().deleteRow().run()} />
          <TextButton
            label={editorText.deleteColumn}
            onClick={() => chain().deleteColumn().run()}
          />
          <TextButton label={editorText.deleteTable} onClick={() => chain().deleteTable().run()} />
        </div>
      )}
    </div>
  );
}
