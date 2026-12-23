import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Notice, StatusPill, useToast } from '@/components/ui';
import {
  getErrorDetail,
  recordManualAbrVerification,
  verifyCompanyAbnLive,
  type ManualAbrVerifyPayload,
} from '@/lib/api';
import { formatDateTime } from '@/lib/leads';

export type ManualAbrAssistInfo = {
  configured: boolean;
  abn: string;
  active: boolean | null;
  entityName: string | null;
  abnStatus: string | null;
  gstRegistered?: boolean | null;
  gstEffectiveFrom?: string | null;
  message: string;
};

type Props = {
  companyId: string;
  companyType: string;
  abn: string | null;
  abrStatus?: string | null;
  abrLastCheckedAt?: string | null;
  gstRegistered?: boolean;
  gstEffectiveFrom?: string | null;
  carrierDocMode?: string | null;
  abrAssist?: ManualAbrAssistInfo | null;
  canVerify: boolean;
  /** Optional query keys to invalidate on save in addition to default compliance/company keys. */
  invalidateKeys?: Array<readonly unknown[]>;
  className?: string;
};

function abrStatusTone(status: string | null | undefined) {
  switch (status) {
    case 'VERIFIED':
      return 'ok' as const;
    case 'CANCELLED':
      return 'danger' as const;
    case 'PENDING_ABN_CHECK':
      return 'warn' as const;
    default:
      return 'neutral' as const;
  }
}

export function ManualAbrVerifyCard({
  companyId,
  companyType,
  abn,
  abrStatus,
  abrLastCheckedAt,
  gstRegistered,
  gstEffectiveFrom,
  carrierDocMode,
  abrAssist,
  canVerify,
  invalidateKeys,
  className,
}: Props) {
  const { t } = useTranslation('common');
  const qc = useQueryClient();
  const toast = useToast();

  const cleanedAbn = (abn ?? abrAssist?.abn ?? '').replace(/\D/g, '');
  const abrLookupUrl = cleanedAbn
    ? `https://abr.business.gov.au/ABN/View?id=${encodeURIComponent(cleanedAbn)}`
    : 'https://abr.business.gov.au/';

  const isAbrUnconfigured =
    abrAssist != null &&
    (abrAssist.configured === false || /ABR_GUID/i.test(abrAssist.message ?? ''));

  const [formOpen, setFormOpen] = useState(false);
  const [abnInput, setAbnInput] = useState(cleanedAbn);
  const [abnActive, setAbnActive] = useState(abrStatus !== 'CANCELLED');
  const [gstReg, setGstReg] = useState(Boolean(gstRegistered));
  const [gstFrom, setGstFrom] = useState(
    gstEffectiveFrom ? gstEffectiveFrom.slice(0, 10) : '',
  );
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setAbnInput(cleanedAbn);
  }, [cleanedAbn]);

  useEffect(() => {
    setAbnActive(abrStatus !== 'CANCELLED');
    setGstReg(Boolean(gstRegistered));
    setGstFrom(gstEffectiveFrom ? gstEffectiveFrom.slice(0, 10) : '');
  }, [abrStatus, gstRegistered, gstEffectiveFrom]);

  async function invalidateAll() {
    await qc.invalidateQueries({ queryKey: ['admin', 'company', companyId] });
    await qc.invalidateQueries({ queryKey: ['compliance'] });
    if (invalidateKeys) {
      await Promise.all(
        invalidateKeys.map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
    }
  }

  const manualMutation = useMutation({
    mutationFn: (payload: ManualAbrVerifyPayload) =>
      recordManualAbrVerification(companyId, payload),
    onSuccess: async (res) => {
      setFormError(null);
      setNote('');
      setFormOpen(false);
      await invalidateAll();
      toast.success(
        res.lookup.active
          ? res.lookup.gstRegistered
            ? t('compliance.abrManualSavedGst', {
                defaultValue: 'Manual ABR verification saved — ABN Active, GST Registered (RCTI).',
              })
            : t('compliance.abrManualSavedNoGst', {
                defaultValue:
                  'Manual ABR verification saved — ABN Active, Not GST Registered (Payment Statement).',
              })
          : t('compliance.abrManualSavedCancelled', {
              defaultValue: 'Manual ABR verification saved — ABN marked Cancelled.',
            }),
      );
    },
    onError: (err) => setFormError(getErrorDetail(err)),
  });

  const liveMutation = useMutation({
    mutationFn: () => verifyCompanyAbnLive(companyId, cleanedAbn),
    onSuccess: async (res) => {
      setFormError(null);
      await invalidateAll();
      toast.success(res.lookup.message || t('compliance.abrLiveChecked', { defaultValue: 'Live ABR check completed.' }));
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const isCarrier = companyType === 'CARRIER';
  const effectiveDocMode =
    carrierDocMode ?? (gstRegistered ? 'RCTI' : 'PAYMENT_STATEMENT');

  function handleSaveManual(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const digits = abnInput.replace(/\D/g, '');
    if (digits.length !== 11) {
      setFormError(
        t('compliance.abrManualAbnInvalid', {
          defaultValue: 'Please enter a valid 11-digit ABN.',
        }),
      );
      return;
    }
    const trimmedNote = note.trim();
    if (trimmedNote.length < 3) {
      setFormError(
        t('compliance.abrManualNoteRequired', {
          defaultValue: 'Please add a short verification note (at least 3 characters).',
        }),
      );
      return;
    }
    manualMutation.mutate({
      abn: digits,
      abnActive,
      gstRegistered: abnActive ? gstReg : false,
      gstEffectiveFrom: abnActive && gstReg && gstFrom.trim() ? gstFrom.trim() : null,
      note: trimmedNote,
    });
  }

  return (
    <div className={`clox-card p-4 sm:p-5 text-sm ${className ?? ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-clox-orange shrink-0" aria-hidden />
            <p className="font-semibold text-clox-ink">
              {t('compliance.abrTitle', { defaultValue: 'ABR & GST verification' })}
            </p>
            <StatusPill tone={abrStatusTone(abrStatus)}>
              {abrStatus
                ? abrStatus.replace(/_/g, ' ')
                : t('compliance.abrUnverified', { defaultValue: 'Unverified' })}
            </StatusPill>
            <StatusPill tone={gstRegistered ? 'ok' : 'neutral'}>
              {gstRegistered
                ? isCarrier
                  ? t('compliance.abrGstBadgeRcti', { defaultValue: 'GST Registered · RCTI' })
                  : t('compliance.abrGstBadgeYes', { defaultValue: 'GST Registered' })
                : isCarrier
                  ? t('compliance.abrGstBadgeNoGst', {
                      defaultValue: 'Not GST Registered · Payment Statement',
                    })
                  : t('compliance.abrGstBadgeNo', { defaultValue: 'Not GST Registered' })}
            </StatusPill>
          </div>
          <p className="mt-1.5 text-xs text-clox-mute">
            <span className="font-mono font-medium text-clox-ink">
              {cleanedAbn ? `ABN ${cleanedAbn}` : t('compliance.abrNoAbn', { defaultValue: 'No ABN on file' })}
            </span>
            {abrLastCheckedAt ? (
              <>
                {' · '}
                {t('compliance.abrLastChecked', {
                  date: formatDateTime(abrLastCheckedAt),
                  defaultValue: 'Last verified {{date}}',
                })}
              </>
            ) : null}
            {isCarrier && effectiveDocMode ? (
              <>
                {' · '}
                {effectiveDocMode === 'RCTI' ? 'RCTI' : 'Payment Statement'}
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={abrLookupUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="clox-btn clox-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
          >
            <span>
              {t('compliance.abrOpenLookup', { defaultValue: 'Check on abr.business.gov.au' })}
            </span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>

          {canVerify && cleanedAbn.length === 11 && abrAssist?.configured !== false ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={liveMutation.isPending}
              onClick={() => liveMutation.mutate()}
              className="gap-1.5"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${liveMutation.isPending ? 'animate-spin' : ''}`}
                aria-hidden
              />
              {t('compliance.abrRunLiveCheck', { defaultValue: 'Run live ABR check' })}
            </Button>
          ) : null}

          {canVerify ? (
            <Button
              type="button"
              size="sm"
              variant={formOpen ? 'secondary' : 'primary'}
              onClick={() => {
                setFormError(null);
                setFormOpen((v) => !v);
              }}
            >
              {formOpen
                ? t('cancel', { defaultValue: 'Cancel' })
                : t('compliance.abrManualToggle', {
                    defaultValue: 'Record manual verification',
                  })}
            </Button>
          ) : null}
        </div>
      </div>

      {abrAssist ? (
        <div className="mt-3 rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/50 px-3 py-2 text-xs">
          <p className="text-clox-mute">
            {isAbrUnconfigured
              ? t('compliance.abrNotConfigured', {
                  defaultValue:
                    'Automated ABR lookup is not configured in this environment — verify ABN manually on abr.business.gov.au and record the result below.',
                })
              : abrAssist.message}
          </p>
          {!isAbrUnconfigured ? (
            <p className="mt-1 text-clox-faint">
              {abrAssist.active === true
                ? t('compliance.abrStatusActive', { defaultValue: 'ABN Active' })
                : abrAssist.active === false
                  ? t('compliance.abrStatusInactive', { defaultValue: 'ABN Inactive' })
                  : t('compliance.abrStatusUnavailable', { defaultValue: 'Status unavailable' })}
              {' · '}
              {abrAssist.entityName ?? t('dash')}
              {abrAssist.gstRegistered === true
                ? ` · ${t('compliance.abrGstBadgeYes', { defaultValue: 'GST Registered' })}`
                : abrAssist.gstRegistered === false
                  ? ` · ${t('compliance.abrGstBadgeNo', { defaultValue: 'Not GST Registered' })}`
                  : ''}
            </p>
          ) : null}
        </div>
      ) : null}

      {formOpen && canVerify ? (
        <form
          onSubmit={handleSaveManual}
          className="mt-4 space-y-3 rounded-clox-md border border-clox-border bg-clox-canvas/60 p-4"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
            {t('compliance.abrManualFormTitle', {
              defaultValue: 'Manual ABR & GST Verification (Audited)',
            })}
          </p>

          {formError ? <Notice tone="error">{formError}</Notice> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-clox-ink">
                {t('companies.abn', { defaultValue: 'ABN (11 digits)' })}
              </label>
              <input
                type="text"
                value={abnInput}
                onChange={(e) => setAbnInput(e.target.value)}
                placeholder="51824753556"
                maxLength={14}
                className="clox-input w-full font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-clox-ink">
                {t('compliance.abrManualAbnStatusLabel', { defaultValue: 'ABN Status on ABR' })}
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAbnActive(true)}
                  className={`flex-1 rounded-clox-sm border px-3 py-2 text-xs font-semibold transition ${
                    abnActive
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-clox-border bg-clox-surface text-clox-mute hover:text-clox-ink'
                  }`}
                >
                  {t('compliance.abrStatusActive', { defaultValue: 'ABN Active' })}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAbnActive(false);
                    setGstReg(false);
                  }}
                  className={`flex-1 rounded-clox-sm border px-3 py-2 text-xs font-semibold transition ${
                    !abnActive
                      ? 'border-rose-600 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'border-clox-border bg-clox-surface text-clox-mute hover:text-clox-ink'
                  }`}
                >
                  {t('compliance.abrStatusCancelled', { defaultValue: 'Cancelled' })}
                </button>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-clox-ink">
                {t('compliance.abrManualGstLabel', { defaultValue: 'GST Registration Status' })}
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!abnActive}
                  onClick={() => setGstReg(true)}
                  className={`flex-1 rounded-clox-sm border px-3 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                    abnActive && gstReg
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-clox-border bg-clox-surface text-clox-mute hover:text-clox-ink'
                  }`}
                >
                  {isCarrier
                    ? t('compliance.abrManualGstYesRcti', { defaultValue: 'Yes — GST (RCTI)' })
                    : t('compliance.abrGstBadgeYes', { defaultValue: 'GST Registered' })}
                </button>
                <button
                  type="button"
                  disabled={!abnActive}
                  onClick={() => setGstReg(false)}
                  className={`flex-1 rounded-clox-sm border px-3 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                    !abnActive || !gstReg
                      ? 'border-amber-600 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'border-clox-border bg-clox-surface text-clox-mute hover:text-clox-ink'
                  }`}
                >
                  {isCarrier
                    ? t('compliance.abrManualGstNoStmt', {
                        defaultValue: 'No — Payment Statement',
                      })
                    : t('compliance.abrGstBadgeNo', { defaultValue: 'Not GST Registered' })}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-clox-ink">
                {t('compliance.abrManualGstFromLabel', {
                  defaultValue: 'GST effective from (optional)',
                })}
              </label>
              <input
                type="date"
                value={gstFrom}
                disabled={!abnActive || !gstReg}
                onChange={(e) => setGstFrom(e.target.value)}
                className="clox-input w-full text-xs disabled:opacity-50"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-clox-ink">
              {t('compliance.abrManualNoteLabel', {
                defaultValue: 'Verification note (saved to ABR audit log) *',
              })}
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('compliance.abrManualNotePlaceholder', {
                defaultValue: 'e.g. Checked on abr.business.gov.au — Active & GST registered',
              })}
              maxLength={500}
              className="clox-input w-full text-xs"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setFormOpen(false)}
            >
              {t('cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              disabled={manualMutation.isPending}
            >
              {manualMutation.isPending
                ? t('saving', { defaultValue: 'Saving…' })
                : t('compliance.abrManualSaveBtn', {
                    defaultValue: 'Save ABR verification',
                  })}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
