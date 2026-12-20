import { LIMITS } from '@chat/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { formatBytes } from '../lib/format';

interface AvatarPickerProps {
  name: string;
  /** The current photo on the server. */
  url?: string | null;
  /** A photo that was picked but not uploaded yet. */
  file?: File | null;
  busy?: boolean;
  onPick: (file: File) => void;
  onRemove?: (() => void) | undefined;
}

export function AvatarPicker({ name, url, file, busy, onPick, onRemove }: AvatarPickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    if (picked.size > LIMITS.avatarBytes) {
      setError(`Choose a photo smaller than ${formatBytes(LIMITS.avatarBytes)}.`);
      return;
    }
    setError('');
    onPick(picked);
  };

  const shown = preview ?? url;
  return (
    <div>
      <div className="flex items-center gap-4">
        <Avatar name={name} url={shown} size="lg" />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" busy={busy} onClick={() => input.current?.click()}>
            {shown ? 'Change photo' : 'Add a photo'}
          </Button>
          {onRemove && (
            <Button variant="secondary" busy={busy} onClick={onRemove}>
              Remove
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp"
        hidden
        aria-label="Photo"
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </div>
  );
}
