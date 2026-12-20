import { LIMITS, REPORT_REASONS, type PublicUser, type ReportReason } from '@chat/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { FormError, inputClass } from '../components/Field';
import { showToast } from '../stores/ui';

const REASON_LABELS: Record<ReportReason, string> = {
  spam: 'Spam or a scam',
  harassment: 'Harassment or threats',
  inappropriate: 'Inappropriate content',
  other: 'Something else',
};

interface ReportDialogProps {
  user: PublicUser;
  messageId?: string;
  onClose: () => void;
}

export function ReportDialog({ user, messageId, onClose }: ReportDialogProps) {
  const [reason, setReason] = useState<ReportReason>('spam');
  const [details, setDetails] = useState('');
  const detailsId = useId();
  const report = useMutation({
    mutationFn: () =>
      api(`/users/${user.id}/report`, { method: 'POST', body: { reason, details, messageId } }),
    onSuccess: () => {
      showToast('Thank you. Your report was saved.');
      onClose();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    report.mutate();
  };
  return (
    <Dialog title={`Report ${user.displayName}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend className="mb-1 font-medium">What is wrong?</legend>
          {REPORT_REASONS.map((value) => (
            <label key={value} className="flex min-h-9 items-center gap-3">
              <input
                type="radio"
                name="reason"
                checked={reason === value}
                onChange={() => setReason(value)}
                className="size-4 accent-accent"
              />
              {REASON_LABELS[value]}
            </label>
          ))}
        </fieldset>
        <div>
          <label htmlFor={detailsId} className="mb-1 block font-medium">
            Details (optional)
          </label>
          <textarea
            id={detailsId}
            rows={3}
            maxLength={LIMITS.reportDetailsMax}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            className={inputClass}
          />
        </div>
        <FormError>{report.error && errorMessage(report.error)}</FormError>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={report.isPending}>
            Send report
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
