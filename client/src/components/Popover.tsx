import type { LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './Button';

const GAP = 6;
const MARGIN = 8;

interface PopoverProps {
  label: string;
  icon: LucideIcon;
  size?: 'sm' | 'md';
  children: (close: () => void) => ReactNode;
}

/** A button that opens a small panel next to itself, kept inside the window. */
export function Popover({ label, icon, size, children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !button.current || !panel.current) return;
    const anchor = button.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height, style } = panel.current;
    const below = anchor.bottom + GAP;
    const top = below + height > window.innerHeight - MARGIN ? anchor.top - GAP - height : below;
    const left = Math.min(anchor.left, window.innerWidth - width - MARGIN);
    style.top = `${Math.max(MARGIN, top)}px`;
    style.left = `${Math.max(MARGIN, left)}px`;
    panel.current.querySelector<HTMLElement>('button, a')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <IconButton
        ref={button}
        icon={icon}
        label={label}
        aria-expanded={open}
        size={size}
        onClick={() => setOpen(!open)}
      />
      {open &&
        createPortal(
          <div
            ref={panel}
            role="group"
            aria-label={label}
            className="fixed z-30 rounded-xl border border-line bg-panel p-1.5 shadow-lg"
          >
            {children(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </>
  );
}

interface PopoverItemProps {
  icon: LucideIcon;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}

export function PopoverItem({ icon: Icon, danger, onClick, children }: PopoverItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-9 w-full items-center gap-3 rounded-lg px-3 text-left hover:bg-canvas ${danger ? 'text-danger' : ''}`}
    >
      <Icon aria-hidden className="size-4" />
      {children}
    </button>
  );
}
