import { useTranslation } from 'react-i18next';
import { Notice } from '@/components/ui';
import { formatDollars } from '@/lib/currency';
import { cn } from '@/lib/cn';
import type { RateFloorPreview } from '@/lib/api/jobs';

type FloorBits = {
  exGstCents: number | null | undefined;
  incGstCents: number | null | undefined;
  versionLabel?: string | null;
  versionId?: string | null;
  breakdown?: Record<string, unknown> | null;
  message?: string | null;
};

function fromPreview(p: RateFloorPreview): FloorBits {
  return {
    exGstCents: p.floorExGstCents,
    incGstCents: p.floorIncGstCents,
    versionLabel: p.versionLabel,
    versionId: p.versionId,
    breakdown: p.breakdown,
    message: p.message,
  };
}

export function JobRateFloorPanel({
  preview,
  fallback,
  estimateIncGstCents,
  loading,
  errorText,
  className,
}: {
  preview?: RateFloorPreview | null;
  fallback?: FloorBits | null;
  estimateIncGstCents?: number | null;
  loading?: boolean;
  errorText?: string | null;
  className?: string;
}) {
  const { t } = useTranslation('common');
  const floor = preview ? fromPreview(preview) : fallback;
  const ex = floor?.exGstCents ?? null;
  const inc = floor?.incGstCents ?? null;
  if (loading) {
    return (
      <p className={cn('text-xs text-clox-mute', className)}>
        {t('jobs.floorLoading', { defaultValue: 'Calculating price guide…' })}
      </p>
    );
  }
  if (errorText) {
    return (
      <Notice tone="warn" className={className}>
        {errorText}
      </Notice>
    );
  }
  if (inc == null || inc <= 0) return null;

  const below =
    estimateIncGstCents != null &&
    estimateIncGstCents > 0 &&
    estimateIncGstCents < inc;
  const estimateAbove =
    estimateIncGstCents != null &&
    estimateIncGstCents > 0 &&
    estimateIncGstCents > inc;
  const exDistinct =
    ex != null && ex > 0 && Math.abs(ex - inc) >= 1;

  return (
    <div className={cn('space-y-2', className)}>
      <Notice tone={below ? 'warn' : 'info'}>
        <p className="text-sm font-medium text-clox-ink">
          {exDistinct
            ? `Minimum carrier rate: ${formatDollars(ex!)} ex GST (${formatDollars(inc)} inc GST)`
            : `Minimum carrier rate: ${formatDollars(inc)} inc GST`}
        </p>
        {below ? (
          <p className="mt-1 text-xs">
            Current estimate ({formatDollars(estimateIncGstCents ?? 0)}) is below the minimum
            carrier rate for this vehicle class.
          </p>
        ) : null}
        {estimateAbove ? (
          <p className="mt-1 text-xs text-clox-mute">
            Typical market estimate: {formatDollars(estimateIncGstCents ?? 0)} inc GST. Final price
            is set by the verified carrier bid you choose.
          </p>
        ) : (
          <p className="mt-1 text-xs text-clox-mute">
            Verified Australian carriers bid competitively at or above this fair minimum rate.
          </p>
        )}
        <p className="mt-1 text-[11px] text-clox-mute">
          {t('jobs.estimateExclusionsNote', {
            defaultValue:
              'Excludes tolls, permits, and platform service fee shown at checkout.',
          })}
        </p>
      </Notice>
    </div>
  );
}
