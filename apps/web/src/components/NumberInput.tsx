import { useState, type ComponentProps } from 'react';
import { formatDecimal, parseDecimal } from '@/lib/numbers';
import { Input } from './ui/input';

/**
 * A number typed as text, so that "-", "7," or "7,5" can be written. It reports a number, or
 * undefined when the text is empty; `onInvalidChange` tells whether the text is not a number.
 */
export function NumberInput({
  value,
  onValueChange,
  onInvalidChange,
  ...props
}: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: number | undefined;
  onValueChange: (value: number | undefined) => void;
  onInvalidChange?: (invalid: boolean) => void;
}) {
  const [text, setText] = useState(value === undefined ? '' : formatDecimal(value));

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const parsed = parseDecimal(next);
        const invalid = next.trim() !== '' && parsed === undefined;
        onInvalidChange?.(invalid);
        if (!invalid) onValueChange(parsed);
      }}
      {...props}
    />
  );
}
