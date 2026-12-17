import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Eye, ShieldAlert, X } from 'lucide-react';
import { Button, Field, useToast } from './ui';
import {
  revealAdminJobCarrier,
  type RevealJobCarrierResponse,
} from '../lib/api/admin';
import { getErrorDetail } from '../lib/api';

/**
 * Spec §2 & §8 / Acceptance Test #13:
 * Admin-only "View carrier details" action for disputes & claims with mandatory reason + activity log.
 */
export function RevealCarrierButton({ jobId }: { jobId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [revealed, setRevealed] = useState<RevealJobCarrierResponse | null>(null);

  const revealMut = useMutation({
    mutationFn: () => revealAdminJobCarrier(jobId, reason.trim()),
    onSuccess: (data) => {
      setRevealed(data);
      toast.success(t('auTax.revealSuccess'));
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => {
          setRevealed(null);
          setReason('');
          setOpen(true);
        }}
      >
        <Eye className="mr-1.5 h-3.5 w-3.5" />
        {t('auTax.revealBtn')}
      </Button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-clox-lg border border-clox-border bg-clox-surface p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-clox-border pb-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-clox-orange" />
                <h3 className="font-display text-base font-semibold text-clox-ink">
                  {t('auTax.revealTitle')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-clox-mute hover:text-clox-ink"
                aria-label={t('auTax.close')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!revealed ? (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-clox-mute">{t('auTax.revealDesc')}</p>
                <Field
                  label={t('auTax.revealReasonLabel')}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t('auTax.revealReasonPlaceholder')}
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setOpen(false)}
                  >
                    {t('auTax.cancel')}
                  </Button>
                  <Button
                    type="button"
                    variant="cta"
                    disabled={reason.trim().length < 5 || revealMut.isPending}
                    onClick={() => revealMut.mutate()}
                  >
                    {revealMut.isPending
                      ? t('auTax.savingRecord')
                      : t('auTax.revealConfirm')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-xs">
                <div className="space-y-1.5 rounded-clox-md border border-clox-border bg-clox-bg p-3">
                  <div>
                    <span className="text-clox-mute">{t('auTax.legalName')}: </span>
                    <strong className="text-clox-ink">{revealed.carrier.legalName}</strong>
                  </div>
                  {revealed.carrier.tradingName ? (
                    <div>
                      <span className="text-clox-mute">{t('auTax.tradingName')}: </span>
                      <span className="text-clox-ink">{revealed.carrier.tradingName}</span>
                    </div>
                  ) : null}
                  <div>
                    <span className="text-clox-mute">{t('auTax.abn')}: </span>
                    <span className="font-mono text-clox-ink">
                      {revealed.carrier.abn ?? '-'}
                    </span>
                  </div>
                  <div>
                    <span className="text-clox-mute">{t('auTax.email')}: </span>
                    <span className="text-clox-ink">{revealed.carrier.email ?? '-'}</span>
                  </div>
                  <div>
                    <span className="text-clox-mute">{t('auTax.phone')}: </span>
                    <span className="text-clox-ink">{revealed.carrier.phone ?? '-'}</span>
                  </div>
                  <div>
                    <span className="text-clox-mute">{t('auTax.address')}: </span>
                    <span className="text-clox-ink">{revealed.carrier.address ?? '-'}</span>
                  </div>
                </div>
                <p className="text-[11px] text-clox-mute">
                  {t('auTax.loggedAt', {
                    time: new Date(revealed.revealedAt).toLocaleString(),
                    reason: revealed.reason,
                  })}
                </p>
                <div className="flex justify-end">
                  <Button type="button" variant="cta" onClick={() => setOpen(false)}>
                    {t('auTax.done')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
