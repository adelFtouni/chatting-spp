import { LIMITS } from '@chat/shared';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
} from 'react';
import { inputClass } from '../components/Field';

const MAX_HEIGHT = 160;

const usesTouch = () => window.matchMedia('(pointer: coarse)').matches;

interface MessageInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  onPaste?: (event: ClipboardEvent) => void;
}

/** Grows with the text. Enter sends, except on touch keyboards, where it starts a new line. */
export const MessageInput = forwardRef<HTMLTextAreaElement | null, MessageInputProps>(
  function MessageInput({ value, onChange, onSubmit, onCancel, onPaste }, ref) {
    const input = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(
      ref,
      () => input.current,
    );

    useLayoutEffect(() => {
      if (!input.current) return;
      const { style } = input.current;
      style.height = 'auto';
      // The two extra pixels are the border.
      style.height = `${Math.min(input.current.scrollHeight + 2, MAX_HEIGHT)}px`;
    }, [value]);

    useEffect(() => {
      // On phones this would open the keyboard over the messages.
      if (!usesTouch()) input.current?.focus();
    }, []);

    return (
      <textarea
        ref={input}
        rows={1}
        value={value}
        maxLength={LIMITS.messageMax}
        aria-label="Message"
        placeholder="Message"
        onChange={(event) => onChange(event.target.value)}
        onPaste={onPaste}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel?.();
          // While composing, for example in Japanese, Enter only accepts a suggestion.
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          if (usesTouch()) return;
          event.preventDefault();
          onSubmit();
        }}
        className={`${inputClass} min-w-0 flex-1 resize-none`}
      />
    );
  },
);
