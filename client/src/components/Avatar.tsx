import { Users } from 'lucide-react';

const SIZES = {
  sm: 'size-8 text-xs',
  md: 'size-11 text-sm',
  lg: 'size-20 text-2xl',
};

interface AvatarProps {
  name: string;
  url?: string | null;
  size?: keyof typeof SIZES;
  online?: boolean;
  isGroup?: boolean;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0] ?? '';
  const last = words.length > 1 ? (words.at(-1) ?? '') : '';
  return ([...first].slice(0, 1).join('') + [...last].slice(0, 1).join('')).toUpperCase();
}

/** Decorative: the name is always written next to it. */
export function Avatar({ name, url, size = 'md', online, isGroup }: AvatarProps) {
  return (
    <span aria-hidden className={`relative inline-block shrink-0 ${SIZES[size]}`}>
      {url ? (
        <img src={url} alt="" className="size-full rounded-full object-cover" />
      ) : (
        <span className="grid size-full place-items-center rounded-full bg-accent/25 font-semibold">
          {isGroup ? <Users className="size-1/2" /> : initials(name)}
        </span>
      )}
      {online && (
        <span className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-panel bg-accent" />
      )}
    </span>
  );
}
