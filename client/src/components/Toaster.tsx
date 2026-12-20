import { X } from 'lucide-react';
import { dismissToast, useUi } from '../stores/ui';
import { IconButton } from './Button';

export function Toaster() {
  const toasts = useUi((state) => state.toasts);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex flex-col items-center gap-2 px-4"
    >
      {toasts.map(({ id, message, kind }) => (
        <div
          key={id}
          className={`pointer-events-auto flex items-center gap-2 rounded-xl border py-1 pr-1 pl-4 shadow-lg ${
            kind === 'error' ? 'border-danger bg-danger-soft' : 'border-line bg-panel'
          }`}
        >
          {message}
          <IconButton icon={X} label="Dismiss" onClick={() => dismissToast(id)} />
        </div>
      ))}
    </div>
  );
}
