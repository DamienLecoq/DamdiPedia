import { normalizeStrum, STROKE_SYMBOLS, type Stroke } from '@damdipedia/shared';
import { Delete, Space } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { musicText } from '@/texts/music';
import { StrumPattern } from './StrumPattern';

const STROKES: Stroke[] = ['down', 'up', 'rest', 'muted'];

/**
 * A strum pattern (spec 10.3): typed with letters (D, U, x, .) that become arrows, or built with
 * the buttons. Saved only when it can be read.
 */
export function StrumInput({
  id,
  describedBy,
  value,
  onChange,
  onInvalidChange,
}: {
  id: string;
  describedBy?: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  onInvalidChange: (invalid: boolean) => void;
}) {
  const [text, setText] = useState(value ?? '');

  function write(next: string) {
    const normalized = next.trim() === '' ? '' : normalizeStrum(next);
    // While typing, a space at the end starts the next beat: kept.
    const shown = normalized === null ? next : `${normalized}${/\s$/.test(next) ? ' ' : ''}`;
    setText(shown);
    onInvalidChange(normalized === null);
    if (normalized !== null) onChange(normalized === '' ? undefined : normalized);
  }

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        aria-describedby={describedBy}
        placeholder={musicText.strumPlaceholder}
        value={text}
        onChange={(event) => write(event.target.value)}
        className="max-w-80 font-bold tracking-wider"
      />
      <div role="group" aria-label={musicText.strumKeys} className="flex flex-wrap gap-1">
        {STROKES.map((stroke) => (
          <Button
            key={stroke}
            type="button"
            variant="outline"
            size="icon"
            aria-label={musicText.strokes[stroke]}
            title={musicText.strokes[stroke]}
            className="text-lg font-extrabold"
            onClick={() => write(`${text}${STROKE_SYMBOLS[stroke]}`)}
          >
            {STROKE_SYMBOLS[stroke]}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={musicText.nextBeat}
          title={musicText.nextBeat}
          disabled={text.trim() === '' || /\s$/.test(text)}
          onClick={() => write(`${text} `)}
        >
          <Space aria-hidden="true" className="size-5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={musicText.eraseStroke}
          title={musicText.eraseStroke}
          disabled={text === ''}
          onClick={() => write(text.trimEnd().slice(0, -1))}
        >
          <Delete aria-hidden="true" className="size-5" />
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{musicText.strumHint}</p>
      {value && <StrumPattern pattern={value} />}
    </div>
  );
}
