'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';

/**
 * A number field that can be emptied while typing: the text is the field's own, the draft gets
 * the number (`fallback` while the field is blank), and leaving a blank field shows the draft's
 * value again; focusing selects the figure, so typing replaces it. A `value` changed from outside (a «Parti da», «Distribuisci il resto») replaces
 * the text.
 */
export function DraftNumberInput({
  value,
  fallback,
  onValue,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & { value: number; fallback: number; onValue: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (text === '' ? value !== fallback : Number(text) !== value) setText(String(value));
  }
  return (
    <Input
      {...props}
      type="number"
      value={text}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        const parsed = Number(raw);
        onValue(raw === '' || !Number.isFinite(parsed) ? fallback : parsed);
      }}
      onFocus={(event) => {
        event.target.select();
        props.onFocus?.(event);
      }}
      onBlur={(event) => {
        if (text === '') setText(String(value));
        props.onBlur?.(event);
      }}
    />
  );
}
