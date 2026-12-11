import { forwardRef } from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/cn';

export type ValidationErrorItem = {
  field: string;
  label: string;
  message: string;
};

type ValidationErrorSummaryProps = {
  title?: string;
  errors: readonly ValidationErrorItem[];
  onFocusField: (field: string) => void;
  className?: string;
};

/**
 * Accessible form error summary that lists invalid fields and jumps focus/scroll
 * directly to the clicked field.
 */
export const ValidationErrorSummary = forwardRef<HTMLDivElement, ValidationErrorSummaryProps>(
  function ValidationErrorSummary({ title, errors, onFocusField, className }, ref) {
    if (errors.length === 0) return null;

    const heading =
      title ??
      (errors.length === 1
        ? 'Please fix 1 field before continuing'
        : `Please fix ${errors.length} fields before continuing`);

    return (
      <div
        ref={ref}
        tabIndex={-1}
        role="alert"
        aria-live="assertive"
        className={cn(
          'mb-4 rounded-clox-md border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg,rgba(220,38,38,0.06))] p-3.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--status-danger)]',
          className,
        )}
      >
        <div className="flex items-start gap-2">
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]"
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[var(--status-danger)]">{heading}</p>
            <ul className="mt-1.5 space-y-1">
              {errors.map((err) => (
                <li key={`${err.field}-${err.message}`}>
                  <button
                    type="button"
                    onClick={() => onFocusField(err.field)}
                    className="text-left text-clox-ink underline decoration-[var(--status-danger)]/60 underline-offset-2 hover:text-[var(--status-danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange rounded-xs"
                  >
                    <span className="font-semibold">{err.label}:</span> {err.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    );
  },
);
