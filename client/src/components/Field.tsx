import { Eye, EyeOff } from 'lucide-react';
import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { IconButton } from './Button';

export const inputClass =
  'w-full min-h-10 rounded-lg border border-line bg-panel px-3 py-2 placeholder:text-muted aria-invalid:border-danger';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  hint?: string;
}

/** A labelled input with its error. Password inputs can be revealed. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, error, hint, type = 'text', ...props },
  ref,
) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === 'password';
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          type={isPassword && revealed ? 'text' : type}
          aria-invalid={Boolean(error)}
          aria-describedby={note ? `${id}-note` : undefined}
          className={`${inputClass} ${isPassword ? 'pr-11' : ''}`}
          {...props}
        />
        {isPassword && (
          <IconButton
            icon={revealed ? EyeOff : Eye}
            label={revealed ? 'Hide password' : 'Show password'}
            onClick={() => setRevealed(!revealed)}
            className="absolute top-0 right-0"
          />
        )}
      </div>
      {note && (
        <p id={`${id}-note`} className={`mt-1 text-sm ${error ? 'text-danger' : 'text-muted'}`}>
          {note}
        </p>
      )}
    </div>
  );
});

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}
