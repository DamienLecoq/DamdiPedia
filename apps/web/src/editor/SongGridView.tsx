import { readSongSections } from '@damdipedia/shared';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Music, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SongGridDialog } from '@/music/SongGridDialog';
import { SongGridDisplay } from '@/music/SongGridDisplay';
import { cn } from '@/lib/utils';
import { musicText } from '@/texts/music';

/** A song grid in the content: shown as it reads, changed from its window. */
export function SongGridView({ node, updateAttributes, editor, selected }: ReactNodeViewProps) {
  const [editing, setEditing] = useState(false);
  const sections = readSongSections(node.attrs.sections);
  const filled = sections.some((section) => section.chords.trim() || section.lyrics.trim());

  return (
    <NodeViewWrapper
      data-song-grid=""
      contentEditable={false}
      className={cn(
        'not-prose my-4 flex flex-col gap-3 rounded-2xl border-2 p-4',
        selected ? 'border-primary' : 'border-border',
      )}
    >
      <div className="flex items-center gap-2">
        <Music aria-hidden="true" className="size-5 text-muted-foreground" />
        <p className="flex-1 font-extrabold">{musicText.songGrid}</p>
        {editor.isEditable && (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil aria-hidden="true" className="size-4" />
            {musicText.editGrid}
          </Button>
        )}
      </div>
      {filled ? (
        <SongGridDisplay sections={sections} />
      ) : (
        <p className="text-sm text-muted-foreground">{musicText.songGridEmpty}</p>
      )}
      <SongGridDialog
        open={editing}
        onOpenChange={setEditing}
        sections={sections}
        onSave={(next) => {
          updateAttributes({ sections: next });
          setEditing(false);
        }}
      />
    </NodeViewWrapper>
  );
}
