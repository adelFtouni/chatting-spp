import type { LucideIcon } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes } from 'react';

const VARIANTS = {
  primary: 'bg-accent text-accent-ink hover:bg-accent-hover',
  secondary: 'border border-line bg-panel hover:bg-canvas',
  danger: 'bg-danger text-danger-ink hover:opacity-90',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  /** Disables the button and tells assistive technology that work is in progress. */
  busy?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', busy = false, className = '', disabled, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled || busy}
      aria-busy={busy}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 font-medium transition-colors disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
});

const TONES = {
  plain: 'text-muted hover:bg-canvas hover:text-ink',
  accent: 'bg-accent text-accent-ink hover:bg-accent-hover',
  danger: 'bg-danger text-danger-ink hover:opacity-90',
  warning: 'bg-danger-soft text-danger',
};
const ICON_BUTTON_SIZES = { sm: 'size-8', md: 'size-10', lg: 'size-14' };

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  /** Read by screen readers and shown as a tooltip. */
  label: string;
  tone?: keyof typeof TONES;
  size?: keyof typeof ICON_BUTTON_SIZES;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, tone = 'plain', size = 'md', className = '', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className={`grid shrink-0 place-items-center rounded-full transition-colors disabled:opacity-50 ${TONES[tone]} ${ICON_BUTTON_SIZES[size]} ${className}`}
      {...props}
    >
      <Icon aria-hidden className="size-5" />
    </button>
  );
});
