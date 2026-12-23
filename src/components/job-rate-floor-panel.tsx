import { useTranslation } from 'react-i18next';
import { Notice } from '@/components/ui';
import { formatDollars } from '@/lib/currency';
import { cn } from '@/lib/cn';
import type { RateFloorPreview, SenderFeeDisclosure } from '@/lib/api/jobs';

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
  senderFee,
  loading,
  errorText,
  className,
}: {
  preview?: RateFloorPreview | null;
  fallback?: FloorBits | null;
  estimateIncGstCents?: number | null;
  senderFee?: SenderFeeDisclosure | null;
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
  const exDistinct =
    ex != null && ex > 0 && Math.abs(ex - inc) >= 1;
  const hasGst = ex != null ? exDistinct : true;

  return (
    <div className={cn('space-y-2', className)}>
      <Notice tone={below ? 'warn' : 'info'}>
        {below ? (
          <>
            <p className="text-sm font-medium text-clox-ink">
              {exDistinct
                ? t('jobs.minCarrierRateExInc', {
                    ex: formatDollars(ex!),
                    inc: formatDollars(inc),
                    defaultValue: 'Minimum carrier rate: {{ex}} ex GST ({{inc}} inc GST)',
                  })
                : hasGst
                  ? t('jobs.minCarrierRateInc', {
                      inc: formatDollars(inc),
                      defaultValue: 'Minimum carrier rate: {{inc}} inc GST',
                    })
                  : t('jobs.minCarrierRateNoGst', {
                      amount: formatDollars(inc),
                      defaultValue: 'Minimum carrier rate: {{amount}} (no GST)',
                    })}
            </p>
            <p className="mt-1 text-xs">
              {t('jobs.estimateBelowFloorWarning', {
                estimate: formatDollars(estimateIncGstCents ?? 0),
                defaultValue:
                  'Current estimate ({{estimate}}) is below the minimum carrier rate for this vehicle class.',
              })}
            </p>
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-clox-ink">
              {estimateIncGstCents != null && estimateIncGstCents > 0
                ? hasGst
                  ? t('jobs.typicalMarketEstimateTitle', {
                      amount: formatDollars(estimateIncGstCents),
                      defaultValue: 'Typical market estimate: {{amount}} inc GST',
                    })
                  : t('jobs.typicalMarketEstimateNoGst', {
                      amount: formatDollars(estimateIncGstCents),
                      defaultValue: 'Typical market estimate: {{amount}} (no GST)',
                    })
                : t('jobs.fairRateMarketplaceTitle', {
                    defaultValue: 'Fair-rate marketplace pricing',
                  })}
            </p>
            <p className="mt-1 text-xs text-clox-mute">
              {t('jobs.fairRateMarketplaceHint', {
                defaultValue:
                  'Verified Australian carriers bid competitively above fair cost-recovery minimums. Final price is set by the carrier bid you choose.',
              })}
            </p>
          </>
        )}
        <p className="mt-1 text-[11px] text-clox-mute">
          {senderFee != null
            ? senderFee.feePercent > 0
              ? senderFee.mode === 'EXCLUSIVE'
                ? senderFee.feeIncGstCents > 0
                  ? t('jobs.estimateFeeExclusiveWithAmt', {
                      feePercent: senderFee.feePercent,
                      fee: formatDollars(senderFee.feeIncGstCents),
                      taxSuffix: hasGst ? 'inc GST' : 'no GST',
                      defaultValue:
                        'A {{feePercent}}% CLOX platform fee is added to the accepted bid at checkout (est. {{fee}} {{taxSuffix}} on this estimate). Excludes tolls and permits.',
                    })
                  : t('jobs.estimateFeeExclusive', {
                      feePercent: senderFee.feePercent,
                      defaultValue:
                        'A {{feePercent}}% CLOX platform fee is added to the accepted bid at checkout. Excludes tolls and permits.',
                    })
                : t('jobs.estimateFeeInclusive', {
                    feePercent: senderFee.feePercent,
                    defaultValue:
                      'Listed prices include the {{feePercent}}% CLOX platform fee — no extra service fee is added at checkout. Excludes tolls and permits.',
                  })
              : t('jobs.estimateFeeNone', {
                  defaultValue: 'No CLOX platform service fee applies. Excludes tolls and permits.',
                })
            : t('jobs.estimateExclusionsNote', {
                defaultValue:
                  'Excludes tolls, permits, and platform service fee shown at checkout.',
              })}
        </p>
      </Notice>
    </div>
  );
}
