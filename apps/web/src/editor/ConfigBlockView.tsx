import { blockAttrs, readBlock, type Block } from '@damdipedia/shared';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { ListOrdered, Pencil, Rows3, Table2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { BlockDialog } from '@/blocks/BlockDialog';
import { BlockDisplay } from '@/blocks/BlockDisplay';
import { blockName } from '@/blocks/starter';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { blocksText } from '@/texts/blocks';

const ICONS: Record<Block['kind'], LucideIcon> = {
  table: Table2,
  sections: Rows3,
  steps: ListOrdered,
};

/** A general block in the content: shown as it reads, one action to change it. */
export function ConfigBlockView({ node, updateAttributes, editor, selected }: ReactNodeViewProps) {
  const [editing, setEditing] = useState(false);
  const block = readBlock(node.attrs);
  if (!block) return <NodeViewWrapper data-config-block="" contentEditable={false} />;
  const Icon = ICONS[block.kind];
  const name = blockName(block);
  const save = (next: Block) => updateAttributes(blockAttrs(next));

  return (
    <NodeViewWrapper
      data-config-block=""
      contentEditable={false}
      className={cn(
        'not-prose my-4 flex flex-col gap-3 rounded-2xl border-2 p-4',
        selected ? 'border-primary' : 'border-border',
      )}
    >
      <div className="flex items-center gap-2">
        <Icon aria-hidden="true" className="size-5 text-muted-foreground" />
        <p className="flex-1 font-extrabold">{name}</p>
        {editor.isEditable && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={blocksText.editTitle(name)}
            onClick={() => setEditing(true)}
          >
            <Pencil aria-hidden="true" className="size-4" />
            {blocksText.edit}
          </Button>
        )}
      </div>
      <BlockDisplay
        block={block}
        onToggleStep={
          editor.isEditable && block.kind === 'steps'
            ? (index, done) =>
                save({
                  ...block,
                  data: {
                    steps: block.data.steps.map((step, at) =>
                      at === index ? { ...step, done } : step,
                    ),
                  },
                })
            : undefined
        }
      />
      <BlockDialog
        open={editing}
        onOpenChange={setEditing}
        block={block}
        onSave={(next) => {
          save(next);
          setEditing(false);
        }}
      />
    </NodeViewWrapper>
  );
}
