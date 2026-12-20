import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { ApiError, errorMessage } from '../api/client';

/** Shows a failed request next to the fields it is about, or above the form. */
export function showFormError<T extends FieldValues, C, O>(
  form: UseFormReturn<T, C, O>,
  err: unknown,
): void {
  const fields = err instanceof ApiError ? err.details : [];
  let placed = false;
  for (const { path, message } of fields) {
    const name = path.replace(/^body\./, '');
    if (!(name in form.getValues())) continue;
    form.setError(name as Path<T>, { message }, { shouldFocus: !placed });
    placed = true;
  }
  if (!placed) form.setError('root', { message: errorMessage(err) });
}
