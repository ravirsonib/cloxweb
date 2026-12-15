import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { AbnLookupButton } from '@/components/abn-lookup-button';
import { AuLocalityPicker, formatAuLocalityLabel } from '@/components/au-locality-picker';
import {
  getErrorDetail,
  getRegionsMeta,
  getSenderOnboarding,
  submitSenderVerification,
  updateSenderProfile,
  uploadAndConfirmDocument,
  type SenderOnboarding,
} from '@/lib/api';
import {
  Button,
  ChoiceCheck,
  Field,
  FileInput,
  Notice,
  RadioCardGroup,
  ReadyChecklist,
  Select,
  StepChips,
  useConfirm,
  useToast,
} from '@/components/ui';
import { LoadingBlock } from '@/components/status-blocks';
import {
  abnSchema,
  AU_STATES,
  AU_STATE_OPTIONS,
  auPostcodeErrorForState,
  isValidAuPostcodeForState,
} from '@/lib/validation';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

const SENDER_STEPS = [
  'account_type',
  'invoice',
  'documents',
  'waiting_ops',
  'complete',
] as const;

type SenderStepId = (typeof SENDER_STEPS)[number];

const SENDER_EDITABLE_STEPS: readonly SenderStepId[] = [
  'account_type',
  'invoice',
  'documents',
];

export function SenderOnboardingPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get('returnTo')?.trim() || null;
  const resumeJobHref =
    returnTo &&
    (returnTo === '/jobs/new' ||
      /^\/jobs\/[0-9a-f-]{36}$/i.test(returnTo) ||
      returnTo === '/jobs')
      ? returnTo
      : null;
  const [viewStep, setViewStep] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['sender', 'onboarding'],
    queryFn: () => getSenderOnboarding(),
    enabled: role === AppRole.SENDER,
  });

  const serverStep = query.data?.step;
  useEffect(() => {
    if (serverStep) setViewStep(serverStep);
  }, [serverStep]);

  if (role !== AppRole.SENDER) {
    return <Navigate to="/" replace />;
  }

  if (query.isLoading) {
    return <LoadingBlock label={t('senderOnboarding.loading')} />;
  }

  if (query.isError || !query.data) {
    return <Notice tone="error">{getErrorDetail(query.error)}</Notice>;
  }

  const data = query.data;
  const step = viewStep ?? data.step;
  const canEditSteps =
    data.company.status === 'DRAFT' || data.company.status === 'INFO_REQUESTED';
  const serverIdx = SENDER_STEPS.indexOf(
    (SENDER_STEPS as readonly string[]).includes(data.step)
      ? (data.step as SenderStepId)
      : 'account_type',
  );

  const refreshAndGo = async (
    next?: SenderOnboarding,
    options?: { showSavedToast?: boolean },
  ) => {
    const fresh =
      next ??
      (await qc.fetchQuery({
        queryKey: ['sender', 'onboarding'],
        queryFn: () => getSenderOnboarding(),
      }));
    // Mutation responses must update the cache — otherwise prev/next steps
    // remount with stale empty fields (ABN, invoice, etc.).
    if (next) {
      qc.setQueryData(['sender', 'onboarding'], next);
    }
    if (options?.showSavedToast !== false) {
      toast.success(t('saved'));
    }
    if (fresh?.step) setViewStep(fresh.step);
    return fresh;
  };

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold">{t('senderOnboarding.title')}</h1>
      <p className="mt-2 text-sm text-clox-mute">{t('senderOnboarding.subtitle')}</p>

      <StepChips
        className="mt-4"
        current={step}
        steps={[
          { id: 'account_type', label: t('senderOnboarding.stepAccount') },
          { id: 'invoice', label: t('senderOnboarding.stepInvoice') },
          { id: 'documents', label: t('senderOnboarding.stepDocs') },
          { id: 'waiting_ops', label: t('senderOnboarding.stepOps') },
          { id: 'complete', label: t('senderOnboarding.stepDone') },
        ]}
        onStepSelect={canEditSteps ? setViewStep : undefined}
        canSelectStep={(id, index) => {
          if (!canEditSteps) return false;
          if (!SENDER_EDITABLE_STEPS.includes(id as SenderStepId)) return false;
          return index <= serverIdx || id === data.step;
        }}
      />
      {canEditSteps && step !== data.step ? (
        <p className="mt-2 text-xs text-clox-mute">
          {t('senderOnboarding.viewingPastStep')}{' '}
          <button
            type="button"
            className="font-semibold text-clox-orange hover:underline"
            onClick={() => setViewStep(data.step)}
          >
            {t('senderOnboarding.backToCurrentStep')}
          </button>
        </p>
      ) : null}

      <div className="mt-4 rounded-xl border border-clox-border bg-clox-surface p-3 text-xs text-clox-mute">
        {t('senderOnboarding.statusStrip', {
          statusLabel: t(`companyStatuses.${data.company.status}`, {
            defaultValue: data.company.status,
          }),
          readyLabel: data.goNoGo.canPublishLive ?? data.goNoGo.canBook
            ? t('senderOnboarding.statusReadyPublish')
            : t('senderOnboarding.statusDraftsOnly'),
        })}
        {data.stripeMock ? ' · ' + t('senderOnboarding.stripeMock') : ''}
      </div>

      {step === 'account_type' || step === 'invoice' || step === 'documents' ? (
        <Notice tone="info" className="mt-4">
          {t('senderOnboarding.storyDraftVsLive')}
        </Notice>
      ) : null}

      {resumeJobHref && step !== 'complete' ? (
        <Notice tone="info" className="mt-4">
          {t('senderOnboarding.resumeJobHint', {
            defaultValue:
              'Finish verification so Ops can review you. Your draft job stays private until you publish after approval.',
          })}
          <Link
            to={resumeJobHref}
            className="mt-2 inline-flex font-semibold text-clox-orange hover:underline"
          >
            {t('senderOnboarding.backToJob', { defaultValue: 'Back to job draft' })}
          </Link>
        </Notice>
      ) : null}

      {data.company.status === 'INFO_REQUESTED' ? (
        <Notice tone="warn" className="mt-4">
          {t('senderOnboarding.opsRequestedInfo', {
            note: data.latestCase?.decisionNote ? `: ${data.latestCase.decisionNote}` : '',
          })}
        </Notice>
      ) : null}

      {step === 'account_type' ? (
        <Notice tone="info" className="mt-4 text-xs">
          {t('senderRegister.docsPrepHint', {
            defaultValue:
              'Have handy for verification (PDF or clear photo): ABN & business/ID verification document (or Photo ID for personal accounts).',
          })}
        </Notice>
      ) : null}

      {step === 'account_type' && (
        <AccountStep data={data} onSaved={refreshAndGo} />
      )}

      {step === 'invoice' && <InvoiceStep data={data} onSaved={refreshAndGo} />}

      {step === 'documents' && (
        <DocumentsStep
          companyId={data.company.id}
          accountType={data.company.senderAccountType}
          onSubmitted={async () => {
            await refreshAndGo(undefined, { showSavedToast: false });
          }}
        />
      )}

      {step === 'waiting_ops' && (
        <Notice tone="warn" className="mt-8" title={t('waitingForOps')}>
          <p>
            {t('senderOnboarding.waitingOpsBody', { status: data.latestCase?.status ?? 'OPEN' })}
            {data.latestCase?.decisionNote
              ? ' ' + t('senderOnboarding.notePrefix', { note: data.latestCase.decisionNote })
              : ''}
          </p>
          <p className="mt-2">
            {t('senderOnboarding.waitingOpsDraftNote', {
              defaultValue:
                'Any draft jobs stay hidden from carriers until Ops approves you and you publish.',
            })}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void query.refetch()}>
              {t('refreshStatus')}
            </Button>
            <Link to={resumeJobHref ?? '/jobs'} className="clox-btn clox-btn-secondary inline-flex">
              {t('senderOnboarding.viewDrafts', { defaultValue: 'View draft jobs' })}
            </Link>
          </div>
        </Notice>
      )}

      {step === 'rejected' && (
        <Notice tone="error" className="mt-8">
          {t('applicationRejected')} {data.latestCase?.decisionNote}
        </Notice>
      )}

      {step === 'suspended' && (
        <div className="mt-8 space-y-4">
          <Notice
            tone="error"
            title={t('senderOnboarding.suspendedTitle', { defaultValue: 'Account suspended' })}
          >
            <p>
              {t('senderOnboarding.suspendedBody', {
                defaultValue:
                  'Your sender account is currently suspended and cannot publish live jobs. Please contact CLOX support or review your account status.',
              })}
            </p>
          </Notice>
          <div className="flex flex-wrap gap-2">
            <Link to="/account" className="clox-btn clox-btn-secondary inline-flex">
              {t('nav.account', { defaultValue: 'Account' })}
            </Link>
          </div>
        </div>
      )}

      {step === 'complete' && (
        <div className="mt-8 space-y-4">
          <Notice tone="success" title={t('senderOnboarding.activeTitle')}>
            <p>{t('senderOnboarding.activeBodyPublish')}</p>
            <p className="mt-2 text-sm text-clox-mute">{t('senderOnboarding.activeBody')}</p>
          </Notice>

          <ReadyChecklist
            title={t('senderOnboarding.readyChecklistTitle')}
            items={[
              {
                id: 'ops',
                label: t('senderOnboarding.readyOps'),
                done: data.goNoGo.opsApproved,
              },
              {
                id: 'invoice',
                label: t('senderOnboarding.readyInvoice'),
                done: data.goNoGo.invoiceComplete,
              },
              {
                id: 'publish',
                label: t('senderOnboarding.readyPublish'),
                done: Boolean(data.goNoGo.canPublishLive ?? data.goNoGo.canBook),
                pendingHint: t('senderOnboarding.readyPublishPending'),
              },
            ]}
          />

          <div className="flex flex-wrap gap-2">
            <Link
              to={resumeJobHref ?? '/jobs/new'}
              className="clox-btn clox-btn-cta inline-flex"
            >
              {resumeJobHref
                ? t('senderOnboarding.publishDraftCta')
                : t('senderOnboarding.createJobCta')}
            </Link>
            <Link to="/jobs" className="clox-btn clox-btn-secondary inline-flex">
              {t('senderOnboarding.goToJobs')}
            </Link>
            <Link to="/account" className="clox-btn clox-btn-secondary inline-flex">
              {t('nav.account', { defaultValue: 'Account' })}
            </Link>
          </div>
        </div>
      )}

      <p className="mt-8 text-sm text-clox-faint">
        <Link to="/" className="text-clox-orange hover:underline">
          {t('nav.home')}
        </Link>
      </p>
    </div>
  );
}

type AccountForm = {
  accountType: 'BUSINESS' | 'INDIVIDUAL';
  legalName: string;
  abn: string;
};

type InvoiceForm = {
  abn: string;
  invoiceLegalName: string;
  invoiceAddressLine1: string;
  invoiceSuburb: string;
  invoiceState: string;
  invoicePostcode: string;
  gstRegistered: boolean;
};

function AccountStep({
  data,
  onSaved,
}: {
  data: SenderOnboarding;
  onSaved: (next?: SenderOnboarding) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const regionsMeta = useQuery({
    queryKey: ['jobs', 'meta', 'regions'],
    queryFn: () => getRegionsMeta(),
    staleTime: 60_000,
  });
  const defaultRegionCode =
    data.company.homeRegionCode || regionsMeta.data?.enabledCodes?.[0] || 'VIC';

  const schema = z
    .object({
      accountType: z.enum(['BUSINESS', 'INDIVIDUAL']),
      legalName: z.string().trim().min(2, t('validation.legalNameRequired')).max(160),
      abn: z.string().trim(),
    })
    .superRefine((values, ctx) => {
      if (values.accountType === 'BUSINESS') {
        const abn = abnSchema(t('validation.abnRequired'), t('validation.abnInvalid')).safeParse(
          values.abn,
        );
        if (!abn.success) {
          ctx.addIssue({
            code: 'custom',
            path: ['abn'],
            message: abn.error.issues[0]?.message ?? t('validation.abnInvalid'),
          });
        }
      }
    });

  const form = useForm<AccountForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      accountType: data.company.senderAccountType ?? 'BUSINESS',
      legalName: data.company.legalName || '',
      abn: data.company.abn || '',
    },
  });

  useEffect(() => {
    form.reset({
      accountType: data.company.senderAccountType ?? 'BUSINESS',
      legalName: data.company.legalName || '',
      abn: data.company.abn || '',
    });
  }, [
    data.company.senderAccountType,
    data.company.legalName,
    data.company.abn,
    form,
  ]);

  const accountType = form.watch('accountType');

  const mutation = useMutation({
    mutationFn: (values: AccountForm) =>
      updateSenderProfile({
        accountType: values.accountType,
        legalName: values.legalName,
        abn: values.accountType === 'BUSINESS' ? values.abn.replace(/\s/g, '') : undefined,
        homeRegionCode: defaultRegionCode,
      }),
    onSuccess: (next) => void onSaved(next),
  });

  return (
    <form
      className="mt-8"
      onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
      noValidate
    >
      <h2 className="mb-4 font-display text-lg font-semibold">
        {t('senderOnboarding.stepAccount')}
      </h2>
      <RadioCardGroup
        name="accountType"
        value={accountType}
        onChange={(next) => form.setValue('accountType', next, { shouldValidate: true })}
        options={[
          {
            value: 'BUSINESS',
            title: t('senderOnboarding.accountBusiness'),
            description: t('senderOnboarding.accountBusinessHint'),
          },
          {
            value: 'INDIVIDUAL',
            title: t('senderOnboarding.accountIndividual'),
            description: t('senderOnboarding.accountIndividualHint'),
          },
        ]}
      />
      <Field
        label={t('legalName')}
        required
        error={form.formState.errors.legalName?.message}
        {...form.register('legalName')}
      />
      {accountType === 'BUSINESS' ? (
        <>
          <Field
            label={t('abn')}
            required
            inputMode="numeric"
            error={form.formState.errors.abn?.message}
            {...form.register('abn')}
          />
          <AbnLookupButton
            abn={form.watch('abn') ?? ''}
            onResolved={(res) => {
              if (res.valid && res.entityName) {
                form.setValue('legalName', res.entityName, { shouldDirty: true, shouldValidate: true });
              }
            }}
          />
        </>
      ) : null}
      {mutation.isError ? (
        <Notice tone="error" className="mb-4">
          {getErrorDetail(mutation.error)}
        </Notice>
      ) : null}
      <Button type="submit" variant="cta" disabled={mutation.isPending}>
        {mutation.isPending ? t('saving') : t('saveAndContinue')}
      </Button>
    </form>
  );
}

function InvoiceStep({
  data,
  onSaved,
}: {
  data: SenderOnboarding;
  onSaved: (next?: SenderOnboarding) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const regionsMeta = useQuery({
    queryKey: ['jobs', 'meta', 'regions'],
    queryFn: () => getRegionsMeta(),
    staleTime: 60_000,
  });
  const defaultRegionCode =
    data.company.homeRegionCode || regionsMeta.data?.enabledCodes?.[0] || 'VIC';

  const isBusiness = (data.company.senderAccountType ?? 'BUSINESS') === 'BUSINESS';

  const schema = z
    .object({
      abn: z.string().trim(),
      invoiceLegalName: z.string().trim().min(2, t('validation.invoiceLegalNameRequired')).max(160),
      invoiceAddressLine1: z.string().trim().min(3, t('validation.addressRequired')).max(200),
      invoiceSuburb: z.string().trim().min(2, t('validation.suburbRequired')).max(100),
      invoiceState: z
        .string()
        .trim()
        .toUpperCase()
        .refine((value) => (AU_STATES as readonly string[]).includes(value), {
          message: t('validation.stateInvalid'),
        }),
      invoicePostcode: z.string().trim().regex(/^\d{4}$/, t('validation.postcodeInvalid')),
      gstRegistered: z.boolean(),
    })
    .superRefine((values, ctx) => {
      if (!isValidAuPostcodeForState(values.invoicePostcode, values.invoiceState)) {
        ctx.addIssue({
          code: 'custom',
          path: ['invoicePostcode'],
          message: auPostcodeErrorForState(values.invoiceState),
        });
      }
      if (!isBusiness) return;
      // Prefer form value; fall back to ABN already saved on account step.
      const candidate = (values.abn || data.company.abn || '').replace(/\s/g, '');
      const abn = abnSchema(t('validation.abnRequired'), t('validation.abnInvalid')).safeParse(
        candidate,
      );
      if (!abn.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['abn'],
          message: abn.error.issues[0]?.message ?? t('validation.abnInvalid'),
        });
      }
    });

  const form = useForm<InvoiceForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      abn: data.company.abn || '',
      invoiceLegalName: data.company.invoiceLegalName || data.company.legalName || '',
      invoiceAddressLine1: data.company.invoiceAddressLine1 || '',
      invoiceSuburb: data.company.invoiceSuburb || '',
      invoiceState: data.company.invoiceState || defaultRegionCode,
      invoicePostcode: data.company.invoicePostcode || '',
      gstRegistered: data.company.gstRegistered,
    },
  });

  useEffect(() => {
    form.reset({
      abn: data.company.abn || '',
      invoiceLegalName: data.company.invoiceLegalName || data.company.legalName || '',
      invoiceAddressLine1: data.company.invoiceAddressLine1 || '',
      invoiceSuburb: data.company.invoiceSuburb || '',
      invoiceState: data.company.invoiceState || defaultRegionCode,
      invoicePostcode: data.company.invoicePostcode || '',
      gstRegistered: data.company.gstRegistered,
    });
  }, [
    data.company.abn,
    data.company.invoiceLegalName,
    data.company.legalName,
    data.company.invoiceAddressLine1,
    data.company.invoiceSuburb,
    data.company.invoiceState,
    defaultRegionCode,
    data.company.invoicePostcode,
    data.company.gstRegistered,
    form,
  ]);

  const mutation = useMutation({
    mutationFn: (values: InvoiceForm) => {
      const accountType = data.company.senderAccountType ?? 'BUSINESS';
      const nextAbn = values.abn.replace(/\s/g, '');
      const enabledSet = regionsMeta.data?.enabledCodes
        ? new Set(regionsMeta.data.enabledCodes.map((c) => c.toUpperCase()))
        : null;
      const nextHomeRegion =
        values.invoiceState && (!enabledSet || enabledSet.has(values.invoiceState.toUpperCase()))
          ? values.invoiceState.toUpperCase()
          : defaultRegionCode;
      return updateSenderProfile({
        accountType,
        legalName: data.company.legalName || values.invoiceLegalName,
        // Omit abn when unchanged/empty so server keeps the account-step ABN.
        ...(accountType === 'BUSINESS' && nextAbn
          ? { abn: nextAbn }
          : accountType === 'BUSINESS' && !data.company.abn
            ? { abn: '' }
            : {}),
        homeRegionCode: nextHomeRegion,
        invoiceLegalName: values.invoiceLegalName,
        invoiceAddressLine1: values.invoiceAddressLine1,
        invoiceSuburb: values.invoiceSuburb,
        invoiceState: values.invoiceState,
        invoicePostcode: values.invoicePostcode,
        gstRegistered: values.gstRegistered,
      });
    },
    onSuccess: (next) => void onSaved(next),
  });

  return (
    <form
      className="mt-8"
      onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
      noValidate
    >
      <h2 className="mb-4 font-display text-lg font-semibold">
        {t('senderOnboarding.stepInvoice')}
      </h2>
      {isBusiness ? (
        <Field
          label={t('abn')}
          required
          inputMode="numeric"
          error={form.formState.errors.abn?.message}
          {...form.register('abn')}
        />
      ) : null}
      <Field
        label={t('senderOnboarding.placeholderInvoiceLegalName')}
        required
        error={form.formState.errors.invoiceLegalName?.message}
        {...form.register('invoiceLegalName')}
      />
      <Field
        label={t('senderOnboarding.placeholderAddressLine1')}
        required
        error={form.formState.errors.invoiceAddressLine1?.message}
        {...form.register('invoiceAddressLine1')}
      />
      <AuLocalityPicker
        state={form.watch('invoiceState')}
        selectedLabel={formatAuLocalityLabel(
          form.watch('invoiceSuburb'),
          form.watch('invoiceState'),
          form.watch('invoicePostcode'),
        )}
        placeholder={t('senderOnboarding.localityQuickFillPlaceholder', {
          defaultValue: 'Quick-fill suburb or postcode (e.g. Melbourne or 3000)…',
        })}
        onSelect={(loc) => {
          form.setValue('invoiceSuburb', loc.suburb, { shouldValidate: false, shouldDirty: true });
          form.setValue('invoiceState', loc.state, { shouldValidate: false, shouldDirty: true });
          form.setValue('invoicePostcode', loc.postcode, { shouldValidate: false, shouldDirty: true });
          void form.trigger(['invoiceSuburb', 'invoiceState', 'invoicePostcode']);
        }}
      />
      <div className="grid grid-cols-1 gap-0 sm:grid-cols-3 sm:gap-2">
        <Field
          label={t('senderOnboarding.placeholderSuburb')}
          required
          error={form.formState.errors.invoiceSuburb?.message}
          {...form.register('invoiceSuburb')}
        />
        <Select
          label={t('senderOnboarding.placeholderState')}
          required
          error={form.formState.errors.invoiceState?.message}
          value={form.watch('invoiceState')}
          {...form.register('invoiceState')}
        >
          {AU_STATE_OPTIONS.map((st) => (
            <option key={st.code} value={st.code}>
              {st.label}
            </option>
          ))}
        </Select>
        <Field
          label={t('senderOnboarding.placeholderPostcode')}
          required
          inputMode="numeric"
          maxLength={4}
          error={form.formState.errors.invoicePostcode?.message}
          {...form.register('invoicePostcode')}
        />
      </div>
      <ChoiceCheck className="mb-4" {...form.register('gstRegistered')}>
        {t('senderOnboarding.gstRegistered')}
      </ChoiceCheck>
      {mutation.isError ? (
        <Notice tone="error" className="mb-4">
          {getErrorDetail(mutation.error)}
        </Notice>
      ) : null}
      <Button type="submit" variant="cta" disabled={mutation.isPending}>
        {mutation.isPending ? t('saving') : t('saveAndContinue')}
      </Button>
    </form>
  );
}

function DocumentsStep({
  companyId,
  accountType,
  onSubmitted,
}: {
  companyId: string;
  accountType: 'BUSINESS' | 'INDIVIDUAL' | null;
  onSubmitted: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const toast = useToast();
  const docType = accountType === 'INDIVIDUAL' ? 'GOVERNMENT_ID' : 'ABN_EXTRACT';
  const [file, setFile] = useState<File | null>(null);
  const [docId, setDocId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error(t('senderOnboarding.errorChooseFile'));
      const uploaded = await uploadAndConfirmDocument({
        companyId,
        docType,
        file,
        filenameFallback: 'capture',
      });
      return uploaded.id;
    },
    onSuccess: (id) => {
      setDocId(id);
      setMessage(t('senderOnboarding.documentUploaded'));
      toast.success(t('senderOnboarding.documentUploaded'));
    },
    onError: (err) => {
      toast.error(getErrorDetail(err));
    },
  });

  const submit = useMutation({
    mutationFn: () => {
      if (!docId) throw new Error(t('senderOnboarding.errorUploadFirst'));
      return submitSenderVerification([docId]);
    },
    onSuccess: async () => {
      toast.success(t('senderOnboarding.submitSuccess'));
      await onSubmitted();
    },
    onError: (err) => {
      toast.error(getErrorDetail(err));
    },
  });

  return (
    <div className="mt-8 space-y-4">
      <h2 className="text-lg font-semibold">{t('senderOnboarding.docsTitle')}</h2>
      <p className="text-sm text-clox-mute">
        {t('senderOnboarding.docsRequired', {
          docType:
            docType === 'GOVERNMENT_ID' ? 'Government Photo ID' : 'ABN Registration Extract',
        })}
      </p>
      <FileInput
        className="mb-0"
        accept=".pdf,image/jpeg,image/png,image/webp"
        fileName={file?.name ?? null}
        onChange={(e) => {
          upload.reset();
          submit.reset();
          setDocId(null);
          setMessage(null);
          setFile(e.target.files?.[0] ?? null);
        }}
      />
      {(upload.isError || submit.isError) && (
        <Notice tone="error">{getErrorDetail(upload.error ?? submit.error)}</Notice>
      )}
      {message ? <Notice tone="success">{message}</Notice> : null}
      <div className="clox-form-actions">
        <Button
          variant="secondary"
          disabled={!file || upload.isPending}
          onClick={() => upload.mutate()}
        >
          {upload.isPending ? t('uploading') : t('upload')}
        </Button>
        <Button
          variant="cta"
          disabled={!docId || submit.isPending}
          onClick={() => {
            void (async () => {
              const ok = await confirm({
                title: t('confirm.submitComplianceTitle'),
                description: t('confirm.submitComplianceBody'),
                confirmLabel: t('senderOnboarding.submitToOps'),
              });
              if (ok) submit.mutate();
            })();
          }}
        >
          {submit.isPending ? t('submitting') : t('senderOnboarding.submitToOps')}
        </Button>
      </div>
    </div>
  );
}
