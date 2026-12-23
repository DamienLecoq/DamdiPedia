import { MAX_REPEAT, MAX_SONG_SECTIONS, type SongSection } from '@damdipedia/shared';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { FormField } from '@/components/common';
import { NumberInput } from '@/components/NumberInput';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { musicText } from '@/texts/music';

/** The sections of a song grid, changed together and saved at once. */
export function SongGridDialog({
  open,
  onOpenChange,
  sections,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: SongSection[];
  onSave: (sections: SongSection[]) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        {/* Mounted while open: each opening starts from the grid as saved. */}
        <GridForm sections={sections} onSave={onSave} />
      </DialogContent>
    </Dialog>
  );
}

function GridForm({
  sections: saved,
  onSave,
}: {
  sections: SongSection[];
  onSave: (sections: SongSection[]) => void;
}) {
  const [sections, setSections] = useState<SongSection[]>(saved);

  function change(index: number, patch: Partial<SongSection>) {
    setSections((current) =>
      current.map((section, at) => (at === index ? { ...section, ...patch } : section)),
    );
  }

  function swap(index: number, other: number) {
    setSections((current) => {
      const next = [...current];
      const a = next[index];
      const b = next[other];
      if (!a || !b) return current;
      next[index] = b;
      next[other] = a;
      return next;
    });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    onSave(
      sections.map((section) => ({
        ...section,
        name: section.name.trim(),
        chords: section.chords.trim(),
        lyrics: section.lyrics.replace(/\s+$/, ''),
      })),
    );
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{musicText.gridTitle}</DialogTitle>
        <DialogDescription>{musicText.gridIntro}</DialogDescription>
      </DialogHeader>

      <ol className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
        {sections.map((section, index) => {
          const number = index + 1;
          const id = `song-section-${number}`;
          return (
            <li
              // Sections have no id: their place is theirs while the window is open.
              key={index}
              aria-label={musicText.section(number)}
              className="flex flex-col gap-3 rounded-xl border-2 border-border p-3"
            >
              <div className="flex flex-wrap items-end gap-3">
                <FormField label={musicText.sectionName} htmlFor={`${id}-name`} className="w-44">
                  <Input
                    id={`${id}-name`}
                    maxLength={60}
                    placeholder={musicText.sectionNamePlaceholder}
                    value={section.name}
                    onChange={(event) => change(index, { name: event.target.value })}
                  />
                </FormField>
                <FormField
                  label={musicText.sectionChords}
                  htmlFor={`${id}-chords`}
                  className="min-w-48 flex-1"
                >
                  <Input
                    id={`${id}-chords`}
                    maxLength={500}
                    placeholder={musicText.chordsPlaceholder}
                    value={section.chords}
                    onChange={(event) => change(index, { chords: event.target.value })}
                  />
                </FormField>
                <FormField
                  label={musicText.sectionRepeat}
                  htmlFor={`${id}-repeat`}
                  className="w-28"
                >
                  <NumberInput
                    id={`${id}-repeat`}
                    value={section.repeat}
                    onValueChange={(value) =>
                      change(index, {
                        repeat: Math.min(MAX_REPEAT, Math.max(1, Math.round(value ?? 1))),
                      })
                    }
                  />
                </FormField>
                <span className="flex gap-1 pb-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={musicText.sectionUp(number)}
                    disabled={index === 0}
                    onClick={() => swap(index, index - 1)}
                  >
                    <ArrowUp aria-hidden="true" className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={musicText.sectionDown(number)}
                    disabled={index === sections.length - 1}
                    onClick={() => swap(index, index + 1)}
                  >
                    <ArrowDown aria-hidden="true" className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={musicText.removeSection(number)}
                    onClick={() =>
                      setSections((current) => current.filter((_section, at) => at !== index))
                    }
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Button>
                </span>
              </div>
              <FormField label={musicText.sectionLyrics} htmlFor={`${id}-lyrics`}>
                <Textarea
                  id={`${id}-lyrics`}
                  rows={3}
                  maxLength={5000}
                  value={section.lyrics}
                  onChange={(event) => change(index, { lyrics: event.target.value })}
                />
              </FormField>
            </li>
          );
        })}
      </ol>

      {sections.length < MAX_SONG_SECTIONS && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() =>
            setSections((current) => [
              ...current,
              { name: musicText.newSection, chords: '', repeat: 1, lyrics: '' },
            ])
          }
        >
          <Plus aria-hidden="true" className="size-4" />
          {musicText.addSection}
        </Button>
      )}

      <DialogFooter>
        <Button type="submit">{musicText.save}</Button>
      </DialogFooter>
    </form>
  );
}
