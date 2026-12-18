/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Associates native inputs with labels, supporting text and explicit validation errors.
 */

import { useId } from 'react';
import type { InputHTMLAttributes } from 'react';
import { FormMessage } from './FormMessage';
import './Input.css';

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string;
  variant?: 'underline' | 'outlined';
};

export function Input({
  label,
  hint,
  error,
  variant = 'underline',
  id,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const description = [describedBy, hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="unicon-field">
      <label className="unicon-field__label" htmlFor={inputId}>
        {label}
      </label>
      <input
        {...props}
        id={inputId}
        className={`unicon-input unicon-input--${variant} ${className}`}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={description}
      />
      {hint && <FormMessage id={`${inputId}-hint`}>{hint}</FormMessage>}
      {error && (
        <FormMessage id={`${inputId}-error`} error>
          {error}
        </FormMessage>
      )}
    </div>
  );
}
