import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Download, FileSpreadsheet, FileText, Lock, ShieldCheck } from 'lucide-react';
import { Button, Field, Notice, useToast } from './ui';
import {
  acceptRctiAgreement,
  downloadBasCsv,
  downloadCarrierStatement,
  downloadSerrCsv,
  downloadTparFile,
  fetchTparReport,
  getActiveRctiTemplate,
  lodgeTparRun,
  type TparReportDto,
} from '../lib/api/ato-invoicing';
import { getErrorDetail } from '../lib/api';

function currentAuFyStartYear(): number {
  const now = new Date();
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

/**
 * Super Admin ATO & Accountant Reports Panel (Spec §8 & §9):
 * BAS CSV, TPAR Yearly Export (CSV / Job-by-Job CSV / PDF + Warnings + Lodge Lock), SERR 6-Monthly CSV.
 */
export function SuperAdminAtoExportsPanel() {
  const { t } = useTranslation();
  const toast = useToast();
  const defaultFy = currentAuFyStartYear();
  const [fyStartYear, setFyStartYear] = useState(defaultFy);
  const [basQuarter, setBasQuarter] = useState<1 | 2 | 3 | 4>(1);
  const [serrHalf, setSerrHalf] = useState<'H1' | 'H2'>('H2');
  const [tparPreview, setTparPreview] = useState<TparReportDto | null>(null);
  const [receiptId, setReceiptId] = useState('');

  const previewTparMut = useMutation({
    mutationFn: () => fetchTparReport(fyStartYear, true),
    onSuccess: (data) => {
      setTparPreview(data);
      toast.success(
        t('auTax.tparLoaded', {
          period: data.periodKey,
          count: data.payees.length,
        }),
      );
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const lodgeMut = useMutation({
    mutationFn: () => {
      if (!tparPreview?.run?.id) throw new Error('Check report first');
      return lodgeTparRun(tparPreview.run.id, receiptId.trim());
    },
    onSuccess: (res) => {
      toast.success(
        t('auTax.tparLodged', { receipt: res.lodgmentReceiptId }),
      );
      setReceiptId('');
      void previewTparMut.mutate();
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  return (
    <section className="clox-card space-y-5 p-6 shadow-clox-1">
      <div className="border-b border-clox-border pb-3">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-clox-orange" />
          <h2 className="font-display text-base font-semibold text-clox-ink">
            {t('auTax.exportsTitle')}
          </h2>
        </div>
        <p className="mt-1 text-xs text-clox-mute">{t('auTax.exportsSubtitle')}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {/* BAS Export */}
        <div className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
          <h3 className="font-display text-sm font-semibold text-clox-ink">
            {t('auTax.basCardTitle')}
          </h3>
          <div className="flex gap-2">
            <select
              value={basQuarter}
              onChange={(e) => setBasQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
              className="rounded-clox-md border border-clox-border bg-clox-bg px-2.5 py-1.5 text-xs text-clox-ink"
            >
              <option value={1}>Q1 (Jul–Sep)</option>
              <option value={2}>Q2 (Oct–Dec)</option>
              <option value={3}>Q3 (Jan–Mar)</option>
              <option value={4}>Q4 (Apr–Jun)</option>
            </select>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void downloadBasCsv({ year: fyStartYear, quarter: basQuarter }).catch((e) =>
                  toast.error(getErrorDetail(e)),
                )
              }
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t('auTax.basCsvBtn')}
            </Button>
          </div>
        </div>

        {/* TPAR Yearly Export */}
        <div className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
          <h3 className="font-display text-sm font-semibold text-clox-ink">
            {t('auTax.tparCardTitle')}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              value={fyStartYear}
              onChange={(e) => setFyStartYear(Number(e.target.value) || defaultFy)}
              className="w-24 rounded-clox-md border border-clox-border bg-clox-bg px-2.5 py-1.5 text-xs text-clox-ink"
            />
            <Button
              type="button"
              variant="cta"
              size="sm"
              disabled={previewTparMut.isPending}
              onClick={() => previewTparMut.mutate()}
            >
              {previewTparMut.isPending ? t('auTax.checking') : t('auTax.checkReport')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void downloadTparFile(fyStartYear, 'csv').catch((e) =>
                  toast.error(getErrorDetail(e)),
                )
              }
            >
              {t('auTax.summaryCsv')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void downloadTparFile(fyStartYear, 'detail-csv').catch((e) =>
                  toast.error(getErrorDetail(e)),
                )
              }
            >
              {t('auTax.detailCsv')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void downloadTparFile(fyStartYear, 'pdf').catch((e) =>
                  toast.error(getErrorDetail(e)),
                )
              }
            >
              {t('auTax.summaryPdf')}
            </Button>
          </div>
        </div>

        {/* SERR 6-Monthly Export */}
        <div className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
          <h3 className="font-display text-sm font-semibold text-clox-ink">
            {t('auTax.serrCardTitle')}
          </h3>
          <div className="flex gap-2">
            <select
              value={serrHalf}
              onChange={(e) => setSerrHalf(e.target.value as 'H1' | 'H2')}
              className="rounded-clox-md border border-clox-border bg-clox-bg px-2.5 py-1.5 text-xs text-clox-ink"
            >
              <option value="H2">1 Jul – 31 Dec</option>
              <option value="H1">1 Jan – 30 Jun</option>
            </select>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void downloadSerrCsv(fyStartYear, serrHalf).catch((e) =>
                  toast.error(getErrorDetail(e)),
                )
              }
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t('auTax.serrCsvBtn')}
            </Button>
          </div>
        </div>
      </div>

      {tparPreview ? (
        <div className="space-y-3 rounded-clox-md border border-clox-border bg-clox-bg p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-clox-ink">
              TPAR {tparPreview.periodKey} · v{tparPreview.run?.version ?? 1} (
              {tparPreview.run?.status ?? 'DRAFT'})
            </strong>
            <span
              className={
                tparPreview.reconciliation.reconciled
                  ? 'font-semibold text-emerald-700'
                  : 'font-semibold text-red-700'
              }
            >
              {tparPreview.reconciliation.reconciled
                ? t('auTax.totalsMatch')
                : t('auTax.totalsVariance', {
                    amount: (tparPreview.reconciliation.varianceCents / 100).toFixed(2),
                  })}
            </span>
          </div>

          {tparPreview.warnings.length > 0 ? (
            <Notice tone="warn">
              {t('auTax.missingDetailsWarning', {
                count: tparPreview.warnings.length,
                details: tparPreview.warnings
                  .slice(0, 3)
                  .map((w) => `${w.legalName}: ${w.issues.join(', ')}`)
                  .join(' · '),
              })}
            </Notice>
          ) : null}

          {tparPreview.run && tparPreview.run.status !== 'LODGED' ? (
            <div className="flex flex-wrap items-end gap-2 pt-2">
              <Field
                label={t('auTax.receiptLabel')}
                value={receiptId}
                onChange={(e) => setReceiptId(e.target.value)}
                placeholder={t('auTax.receiptPlaceholder')}
              />
              <Button
                type="button"
                variant="cta"
                size="sm"
                disabled={receiptId.trim().length < 2 || lodgeMut.isPending}
                onClick={() => lodgeMut.mutate()}
              >
                <Lock className="mr-1.5 h-3.5 w-3.5" />
                {lodgeMut.isPending ? t('auTax.locking') : t('auTax.markLodged')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Carrier Finance Panel:
 * - Template E: Monthly / AU Financial Year Payout Statement (Xero/MYOB CSV + PDF)
 * - Versioned Carrier Payment Agreement (RCTI) viewer & one-click acceptance (Spec §4.5, §5, §6).
 */
export function CarrierStatementsAndRctiPanel() {
  const { t } = useTranslation();
  const toast = useToast();
  const fy = currentAuFyStartYear();
  const [showRctiModal, setShowRctiModal] = useState(false);
  const [checked, setChecked] = useState(false);

  const rctiQuery = useQuery({
    queryKey: ['settlements', 'rcti-template'],
    queryFn: getActiveRctiTemplate,
    enabled: showRctiModal,
  });

  const acceptMut = useMutation({
    mutationFn: () =>
      acceptRctiAgreement(
        Intl.DateTimeFormat().resolvedOptions().timeZone || 'Australia/Melbourne',
      ),
    onSuccess: (acc) => {
      toast.success(
        t('auTax.rctiAccepted', { version: acc.agreementVersion }),
      );
      setShowRctiModal(false);
      setChecked(false);
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  return (
    <section className="clox-card space-y-4 p-5 shadow-clox-1">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-bold text-clox-ink">
            {t('auTax.carrierPanelTitle')}
          </h3>
          <p className="mt-0.5 text-xs text-clox-mute">
            {t('auTax.carrierPanelSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              void downloadCarrierStatement({ fyStartYear: fy, format: 'csv' }).catch((e) =>
                toast.error(getErrorDetail(e)),
              )
            }
          >
            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
            {t('auTax.downloadXeroCsv', { fy })}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              void downloadCarrierStatement({ fyStartYear: fy, format: 'pdf' }).catch((e) =>
                toast.error(getErrorDetail(e)),
              )
            }
          >
            <FileText className="mr-1.5 h-3.5 w-3.5" />
            {t('auTax.downloadStatementPdf', { fy })}
          </Button>
          <Button
            type="button"
            variant="cta"
            size="sm"
            onClick={() => setShowRctiModal(true)}
          >
            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
            {t('auTax.reviewAcceptRcti')}
          </Button>
        </div>
      </div>

      {showRctiModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-clox-lg border border-clox-border bg-clox-surface p-6 shadow-xl">
            <h3 className="font-display text-base font-semibold text-clox-ink">
              {rctiQuery.data?.title ?? t('auTax.rctiTemplateTitle')}{' '}
              {rctiQuery.data ? `(v${rctiQuery.data.version})` : ''}
            </h3>
            <div className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-clox-md border border-clox-border bg-clox-bg p-4 font-mono text-xs text-clox-ink">
              {rctiQuery.isLoading
                ? t('auTax.loadingAgreement')
                : rctiQuery.data?.bodyText ?? t('auTax.unableLoadAgreement')}
            </div>
            <label className="mt-4 flex items-center gap-2 text-xs text-clox-ink">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              <span>{t('auTax.acceptCheckbox')}</span>
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setShowRctiModal(false)}
              >
                {t('auTax.close')}
              </Button>
              <Button
                type="button"
                variant="cta"
                disabled={!checked || acceptMut.isPending}
                onClick={() => acceptMut.mutate()}
              >
                {acceptMut.isPending ? t('auTax.accepting') : t('auTax.acceptBtn')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
