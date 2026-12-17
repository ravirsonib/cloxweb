import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FileText, ShieldCheck } from 'lucide-react';
import { Button, Field, Notice, useToast } from './ui';
import {
  patchPlatformSettings,
  type PlatformSettings,
} from '../lib/api/admin';
import {
  getActiveRctiTemplate,
  publishRctiTemplate,
} from '../lib/api/ato-invoicing';
import { getErrorDetail } from '../lib/api';

export function CloxTaxInvoicingPanel({
  settings,
}: {
  settings: PlatformSettings | undefined;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();

  const [cloxLegalName, setCloxLegalName] = useState(
    'Achieve Global Enterprises Pty Ltd, trading as Clox',
  );
  const [cloxAbn, setCloxAbn] = useState('48 626 269 387');
  const [cloxGstRegistered, setCloxGstRegistered] = useState(true);
  const [cloxAddress, setCloxAddress] = useState('');
  const [cloxInvoiceEmail, setCloxInvoiceEmail] = useState('');
  const [cloxPaymentTermsUrl, setCloxPaymentTermsUrl] = useState('');
  const [cloxGoverningState, setCloxGoverningState] = useState('Victoria');
  const [surchargesIncludedInSplit, setSurchargesIncludedInSplit] = useState(true);
  const [serrExportEnabled, setSerrExportEnabled] = useState(false);

  const [rctiTitle, setRctiTitle] = useState('');
  const [rctiBody, setRctiBody] = useState('');

  useEffect(() => {
    if (!settings) return;
    setCloxLegalName(
      settings.cloxLegalName ??
        'Achieve Global Enterprises Pty Ltd, trading as Clox',
    );
    setCloxAbn(settings.cloxAbn ?? '48 626 269 387');
    setCloxGstRegistered(settings.cloxGstRegistered ?? true);
    setCloxAddress(settings.cloxAddress ?? '');
    setCloxInvoiceEmail(settings.cloxInvoiceEmail ?? '');
    setCloxPaymentTermsUrl(settings.cloxPaymentTermsUrl ?? '');
    setCloxGoverningState(settings.cloxGoverningState ?? 'Victoria');
    setSurchargesIncludedInSplit(settings.surchargesIncludedInSplit ?? true);
    setSerrExportEnabled(settings.serrExportEnabled ?? false);
  }, [settings]);

  const rctiQuery = useQuery({
    queryKey: ['settlements', 'rcti-template'],
    queryFn: getActiveRctiTemplate,
  });

  useEffect(() => {
    if (!rctiQuery.data) return;
    setRctiTitle(rctiQuery.data.title);
    setRctiBody(rctiQuery.data.bodyText);
  }, [rctiQuery.data]);

  const saveTaxSettings = useMutation({
    mutationFn: () =>
      patchPlatformSettings({
        cloxLegalName: cloxLegalName.trim(),
        cloxAbn: cloxAbn.trim(),
        cloxGstRegistered,
        cloxAddress: cloxAddress.trim() || null,
        cloxInvoiceEmail: cloxInvoiceEmail.trim() || null,
        cloxPaymentTermsUrl: cloxPaymentTermsUrl.trim() || null,
        cloxGoverningState: cloxGoverningState.trim() || 'Victoria',
        surchargesIncludedInSplit,
        serrExportEnabled,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'platform-settings'] });
      toast.success(t('auTax.settingsSaved'));
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const publishRcti = useMutation({
    mutationFn: () =>
      publishRctiTemplate({
        title: rctiTitle.trim(),
        bodyText: rctiBody.trim(),
        isMandatory: true,
      }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['settlements', 'rcti-template'] });
      toast.success(t('auTax.rctiPublished', { version: created.version }));
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  return (
    <section className="clox-card space-y-6 p-6 shadow-clox-1">
      <div className="border-b border-clox-border pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-clox-orange" />
          <h2 className="font-display text-base font-semibold text-clox-ink">
            {t('auTax.settingsTitle')}
          </h2>
        </div>
        <p className="mt-1 text-xs text-clox-mute">{t('auTax.settingsSubtitle')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('auTax.legalNameLabel')}
          value={cloxLegalName}
          onChange={(e) => setCloxLegalName(e.target.value)}
        />
        <Field
          label={t('auTax.abnLabel')}
          value={cloxAbn}
          onChange={(e) => setCloxAbn(e.target.value)}
          placeholder="48 626 269 387"
        />
        <Field
          label={t('auTax.addressLabel')}
          value={cloxAddress}
          onChange={(e) => setCloxAddress(e.target.value)}
          placeholder={t('auTax.addressPlaceholder')}
        />
        <Field
          label={t('auTax.invoiceEmailLabel')}
          type="email"
          value={cloxInvoiceEmail}
          onChange={(e) => setCloxInvoiceEmail(e.target.value)}
          placeholder="accounts@clox.com.au"
        />
        <Field
          label={t('auTax.paymentTermsLabel')}
          value={cloxPaymentTermsUrl}
          onChange={(e) => setCloxPaymentTermsUrl(e.target.value)}
          placeholder="https://clox.com.au/terms"
        />
        <Field
          label={t('auTax.governingStateLabel')}
          value={cloxGoverningState}
          onChange={(e) => setCloxGoverningState(e.target.value)}
          placeholder="Victoria"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex items-start gap-2.5 rounded-clox-md border border-clox-border bg-clox-surface p-3 text-xs">
          <input
            type="checkbox"
            checked={cloxGstRegistered}
            onChange={(e) => setCloxGstRegistered(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <strong className="block text-clox-ink">{t('auTax.gstActiveTitle')}</strong>
            <span className="text-clox-mute">{t('auTax.gstActiveHint')}</span>
          </span>
        </label>

        <label className="flex items-start gap-2.5 rounded-clox-md border border-clox-border bg-clox-surface p-3 text-xs">
          <input
            type="checkbox"
            checked={surchargesIncludedInSplit}
            onChange={(e) => setSurchargesIncludedInSplit(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <strong className="block text-clox-ink">
              {t('auTax.surchargesSplitTitle')}
            </strong>
            <span className="text-clox-mute">{t('auTax.surchargesSplitHint')}</span>
          </span>
        </label>

        <label className="flex items-start gap-2.5 rounded-clox-md border border-clox-border bg-clox-surface p-3 text-xs">
          <input
            type="checkbox"
            checked={serrExportEnabled}
            onChange={(e) => setSerrExportEnabled(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <strong className="block text-clox-ink">{t('auTax.serrEnableTitle')}</strong>
            <span className="text-clox-mute">{t('auTax.serrEnableHint')}</span>
          </span>
        </label>
      </div>

      <div className="flex justify-end">
        <Button
          type="button"
          variant="cta"
          disabled={saveTaxSettings.isPending}
          onClick={() => saveTaxSettings.mutate()}
        >
          {saveTaxSettings.isPending ? t('auTax.saving') : t('auTax.saveSettings')}
        </Button>
      </div>

      {/* ─── Versioned RCTI Agreement Editor ─── */}
      <div className="space-y-3 border-t border-clox-border pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-clox-orange" />
            <h3 className="font-display text-sm font-semibold text-clox-ink">
              {t('auTax.rctiTemplateTitle')}{' '}
              {rctiQuery.data
                ? t('auTax.rctiActiveVersion', { version: rctiQuery.data.version })
                : ''}
            </h3>
          </div>
          <span className="text-xs text-clox-mute">{t('auTax.rctiOldSavedNote')}</span>
        </div>

        {rctiQuery.isError ? (
          <Notice tone="error">{getErrorDetail(rctiQuery.error)}</Notice>
        ) : (
          <>
            <Field
              label={t('auTax.rctiTitleLabel')}
              value={rctiTitle}
              onChange={(e) => setRctiTitle(e.target.value)}
            />
            <div className="space-y-1">
              <label className="block text-xs font-medium text-clox-ink">
                {t('auTax.rctiBodyLabel')}
              </label>
              <textarea
                rows={8}
                value={rctiBody}
                onChange={(e) => setRctiBody(e.target.value)}
                className="w-full rounded-clox-md border border-clox-border bg-clox-surface p-3 font-mono text-xs text-clox-ink focus:border-clox-orange focus:outline-none"
              />
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                disabled={publishRcti.isPending || rctiBody.trim().length < 50}
                onClick={() => publishRcti.mutate()}
              >
                {publishRcti.isPending
                  ? t('auTax.publishing')
                  : t('auTax.publishNewVersion', {
                      version: (rctiQuery.data?.version ?? 0) + 1,
                    })}
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
