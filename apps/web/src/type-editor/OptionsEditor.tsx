import type { FieldDef } from '@damdipedia/shared';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { typesText } from '@/texts/types';
import { withOption } from './draft';

/** The choices of a select, multi-select or status field: renamed, removed or added. */
export function OptionsEditor({
  id,
  def,
  onChange,
}: {
  id: string;
  def: FieldDef;
  onChange: (def: FieldDef) => void;
}) {
  const [label, setLabel] = useState('');
  const options = def.options ?? [];

  function add() {
    if (!label.trim()) return;
    onChange(withOption(def, label));
    setLabel('');
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-[15px] font-extrabold text-sidebar-foreground">
        {typesText.options}
      </legend>
      {options.length > 0 && (
        <ul className="flex flex-col gap-2">
          {options.map((option, index) => (
            <li key={option.value} className="flex items-center gap-2">
              <Input
                aria-label={typesText.optionLabel(index + 1)}
                className="h-11"
                maxLength={60}
                value={option.label}
                onChange={(event) =>
                  onChange({
                    ...def,
                    options: options.map((candidate) =>
                      candidate.value === option.value
                        ? { ...candidate, label: event.target.value }
                        : candidate,
                    ),
                  })
                }
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={typesText.removeOption(option.label)}
                onClick={() =>
                  onChange({
                    ...def,
                    options: options.filter((candidate) => candidate.value !== option.value),
                  })
                }
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id={`${id}-new-option`}
          aria-label={typesText.optionPlaceholder}
          className="h-11"
          maxLength={60}
          placeholder={typesText.optionPlaceholder}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button variant="outline" size="sm" disabled={!label.trim()} onClick={add}>
          {typesText.addOption}
        </Button>
      </div>
    </fieldset>
  );
}
