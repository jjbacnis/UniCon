/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import { useRef } from 'react';
export function OtpInput({
  value,
  onChange,
  disabled,
  invalid,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  invalid: boolean;
}) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  function insert(text: string, index: number) {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 6);
    if (!digits) return;
    const start = digits.length === 6 ? 0 : index;
    const result = value.padEnd(6, ' ').split('');
    for (let offset = 0; offset < digits.length && start + offset < 6; offset++)
      result[start + offset] = digits[offset] ?? ' ';
    onChange(result.join('').trimEnd());
    inputs.current[Math.min(start + digits.length, 5)]?.focus();
  }
  return (
    <fieldset className="unicon-otp">
      <legend className="unicon-sr-only">Six-digit verification code</legend>
      {Array.from({ length: 6 }, (_, index) => (
        <input
          key={index}
          ref={(node) => {
            inputs.current[index] = node;
          }}
          aria-label={`Digit ${index + 1}`}
          aria-invalid={invalid || undefined}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          value={value[index]?.trim() ?? ''}
          disabled={disabled}
          onPaste={(event) => {
            event.preventDefault();
            insert(event.clipboardData.getData('text'), index);
          }}
          onChange={(event) => {
            if (event.target.value) insert(event.target.value, index);
            else {
              const result = value.padEnd(6, ' ').split('');
              result[index] = ' ';
              onChange(result.join('').trimEnd());
            }
          }}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            let target: number | undefined;
            if (event.key === 'ArrowLeft') target = Math.max(0, index - 1);
            if (event.key === 'ArrowRight') target = Math.min(5, index + 1);
            if (event.key === 'Home') target = 0;
            if (event.key === 'End') target = 5;
            if (event.key === 'Backspace') {
              event.preventDefault();
              const at = value[index]?.trim() ? index : Math.max(0, index - 1);
              const result = value.padEnd(6, ' ').split('');
              result[at] = ' ';
              onChange(result.join('').trimEnd());
              target = at;
            }
            if (target !== undefined) {
              event.preventDefault();
              inputs.current[target]?.focus();
            }
          }}
        />
      ))}
    </fieldset>
  );
}
