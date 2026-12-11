import { useEffect, useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

type CollapsibleSectionProps = {
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  defaultOpen?: boolean;
  /** Auto-expands the section when a validation error exists inside it. */
  hasError?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * Keyboard-accessible expandable section that keeps its children mounted in the
 * DOM when collapsed so React Hook Form / controlled inputs never lose values.
 */
export function CollapsibleSection({
  title,
  description,
  badge,
  defaultOpen = false,
  hasError = false,
  className,
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen || hasError);
  const contentId = useId();

  useEffect(() => {
    if (hasError) setOpen(true);
  }, [hasError]);

  return (
    <div
      className={cn(
        'rounded-clox-md border border-clox-border bg-clox-surface',
        hasError && 'border-[var(--status-danger)]/60',
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-clox-md px-3.5 py-2.5 text-left transition-colors hover:bg-clox-surface-alt/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange focus-visible:ring-offset-1"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-clox-ink">{title}</span>
            {badge ? (
              <span className="rounded-full border border-clox-border bg-clox-surface-alt px-2 py-0.5 text-[10px] font-medium text-clox-mute">
                {badge}
              </span>
            ) : null}
          </div>
          {description ? (
            <p className="mt-0.5 text-[11px] text-clox-mute">{description}</p>
          ) : null}
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-clox-mute transition-transform duration-200',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      <div
        id={contentId}
        className={cn(
          'border-t border-clox-border/60 px-3.5 py-3',
          !open && 'hidden',
        )}
      >
        {children}
      </div>
    </div>
  );
}
