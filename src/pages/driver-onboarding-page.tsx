import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { z } from 'zod';
import {
  getDriverAssignability,
  getDriverOnboarding,
  getErrorDetail,
  getRegionsMeta,
  submitDriverProfile,
  uploadAndConfirmDocument,
  type DriverOnboarding,
} from '@/lib/api';
import {
  Button,
  ChoiceCheck,
  Field,
  FileInput,
  Notice,
  ReadyChecklist,
  Select,
  StatusPill,
  StepChips,
  useToast,
} from '@/components/ui';
import { LoadingBlock } from '@/components/status-blocks';
import { driverScopeShortLabel, driverScopeTone, normalizeDriverScope } from '@/lib/driver-scope';
import { isDriverMobileAppOnly } from '@/lib/driver-mobile-handoff';
import { formatCalendarDate, minDateInputValue } from '@/lib/datetime';
import {
  AU_STATES,
  AU_STATE_OPTIONS,
  auPostcodeErrorForState,
  futureDateSchema,
  isValidAuPostcodeForState,
  LICENCE_CLASSES,
  requiredPhoneSchema,
} from '@/lib/validation';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import { useEffect, useRef, useState } from 'react';

function formatLicenceSubmitError(error: unknown, fallback: (err: unknown) => string): string {
  const detail = fallback(error);
  if (/licenceDocumentId/i.test(detail)) {
    return detail.includes('uuid') || /invalid/i.test(detail)
      ? detail
      : 'Upload your driver licence document before submitting.';
  }
  if (/DRIVER_LICENCE_DOC_REQUIRED/i.test(detail)) {
    return 'A usable driver licence document is required before activation. Upload the file and try again.';
  }
  return detail;
}

export function DriverOnboardingPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);
  const queryClient = useQueryClient();
  const [isRenewing, setIsRenewing] = useState(false);

  const onboarding = useQuery({
    queryKey: ['driver', 'onboarding'],
    queryFn: () => getDriverOnboarding(),
    enabled: role === AppRole.DRIVER,
  });

  const assignability = useQuery({
    queryKey: ['driver', 'assignability'],
    queryFn: () => getDriverAssignability(),
    enabled: role === AppRole.DRIVER && onboarding.data?.step === 'complete',
  });

  if (role !== AppRole.DRIVER) {
    return <Navigate to="/" replace />;
  }

  if (onboarding.isLoading) return <LoadingBlock label={t('driverOnboarding.loading')} />;
  if (onboarding.isError) {
    return <Notice tone="error">{getErrorDetail(onboarding.error)}</Notice>;
  }

  const data = onboarding.data!;
  const step = data.step;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ['driver'] });
  }

  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-2xl font-bold text-clox-ink sm:text-3xl">
        {t('driverOnboarding.title')}
      </h1>
      <p className="mt-2 text-sm text-clox-mute">{t('driverOnboarding.subtitle')}</p>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-clox-border bg-clox-surface px-3 py-2.5 text-xs text-clox-mute">
        <span>
          {data.company ? (
            t('driverOnboarding.companyLine', {
              legalName: data.company.legalName,
              statusLabel: t(`drivers.statuses.${data.driver.status}`, {
                defaultValue: data.driver.status,
              }),
            })
          ) : (
            <span className="text-[var(--status-warn)]">{t('driverOnboarding.noCompanyLinked')}</span>
          )}
        </span>
        {data.driver.operatingScope ? (
          <StatusPill tone={driverScopeTone(data.driver.operatingScope)}>
            {driverScopeShortLabel(t, data.driver.operatingScope)}
          </StatusPill>
        ) : null}
      </div>

      {step === 'accept' ? (
        <div className="mt-8 space-y-3">
          <Notice tone="warn">{t('driverOnboarding.inviteNotAccepted')}</Notice>
          <Link to="/login" className="clox-btn clox-btn-secondary inline-flex">
            {t('backToLogin')}
          </Link>
        </div>
      ) : null}

      {step === 'licence' ? (
        <>
          <Notice tone="info" className="mt-4 text-xs">
            {t('driverInvite.docsPrepHint', {
              defaultValue:
                'Have handy (PDF or clear photo): your Australian Driver Licence (front & back), plus DG / BFM certificates if applicable.',
            })}
          </Notice>
          <LicenceStep
            data={data}
            onSaved={refresh}
            companyId={data.company?.id ?? null}
            driverId={data.driver.id}
          />
        </>
      ) : null}

      {step === 'complete' ? (
        <div className="mt-8 space-y-4">
          <Notice
            tone={data.goNoGo.canBeAssigned ? 'success' : 'warn'}
            title={t('driverOnboarding.activeTitle')}
          >
            {t('driverOnboarding.activeBody')}
          </Notice>

          <ReadyChecklist
            title={t('driverOnboarding.readyChecklistTitle')}
            items={[
              {
                id: 'licence',
                label: t('driverOnboarding.licenceLine', {
                  licenceClass: data.driver.licenceClass
                    ? t(`driverOnboarding.licenceClasses.${data.driver.licenceClass}`, {
                        defaultValue: data.driver.licenceClass,
                      })
                    : t('dash'),
                  licenceNo: data.driver.licenceNo,
                  expiry: formatCalendarDate(data.driver.licenceExpiry),
                }),
                done: Boolean(data.driver.licenceNo && data.driver.licenceExpiry),
              },
              {
                id: 'nhvr',
                label: data.driver.nhvrAcknowledgedAt
                  ? t('driverOnboarding.nhvrDone')
                  : t('driverOnboarding.nhvrPending'),
                done: Boolean(data.driver.nhvrAcknowledgedAt),
              },
              {
                id: 'assignable',
                label: data.goNoGo.canBeAssigned
                  ? t('driverOnboarding.readyForTrips')
                  : t('driverOnboarding.notReadyForTrips'),
                done: data.goNoGo.canBeAssigned,
                pendingHint: assignability.data?.reason
                  ? t('driverOnboarding.assignabilityReason', {
                      reason: assignability.data.reason,
                    })
                  : undefined,
              },
            ]}
          />

          <div className="rounded-xl border border-clox-border bg-clox-surface p-4">
            <h2 className="font-display text-base font-semibold text-clox-ink">
              {t('driverOnboarding.profileSummaryTitle')}
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-clox-mute">
              <li>
                {t('driverOnboarding.personalSummary', {
                  name: data.user.name ?? t('dash'),
                  phone: data.user.phone ?? t('dash'),
                })}
              </li>
              <li>
                {t('driverOnboarding.addressSummary', {
                  line: data.driver.addressLine1 ?? t('dash'),
                  suburb: data.driver.suburb ?? t('dash'),
                  state: data.driver.state ?? t('dash'),
                  postcode: data.driver.postcode ?? t('dash'),
                })}
              </li>
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isDriverMobileAppOnly() ? (
              <Link to="/driver/get-app" className="clox-btn clox-btn-cta inline-flex">
                {t('driverOnboarding.openDriverApp', { defaultValue: 'Open CLOX Driver App' })}
              </Link>
            ) : (
              <Link to="/trips" className="clox-btn clox-btn-cta inline-flex">
                {t('driverOnboarding.goToTrips')}
              </Link>
            )}
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsRenewing(!isRenewing)}
            >
              {isRenewing
                ? t('cancel', { defaultValue: 'Cancel' })
                : t('driverOnboarding.renewLicenceBtn', { defaultValue: 'Update / Renew Licence' })}
            </Button>
          </div>
          {isRenewing ? (
            <div className="mt-6 rounded-xl border border-clox-border bg-clox-surface p-4">
              <h3 className="font-display text-base font-semibold text-clox-ink mb-4">
                {t('driverOnboarding.renewLicenceTitle', { defaultValue: 'Submit Renewed Licence' })}
              </h3>
              <LicenceStep
                data={data}
                onSaved={async () => {
                  setIsRenewing(false);
                  await refresh();
                }}
                companyId={data.company?.id ?? null}
                driverId={data.driver.id}
                isRenewal
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 'suspended' ? (
        <div className="mt-8 space-y-6">
          <Notice
            tone="error"
            title={t('driverOnboarding.suspendedTitle', { defaultValue: 'Licence Expired & Account Suspended' })}
          >
            {t('driverOnboarding.suspendedDesc', {
              defaultValue:
                'Your driver licence has expired and your status is currently suspended from taking trips. Please upload your renewed licence document and update your expiry date below to submit for reactivation.',
            })}
          </Notice>
          <div className="rounded-xl border border-clox-border bg-clox-surface p-4">
            <h3 className="font-display text-base font-semibold text-clox-ink mb-4">
              {t('driverOnboarding.renewLicenceTitle', { defaultValue: 'Submit Renewed Licence' })}
            </h3>
            <LicenceStep
              data={data}
              onSaved={refresh}
              companyId={data.company?.id ?? null}
              driverId={data.driver.id}
              isRenewal
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

type LicenceForm = {
  name: string;
  phone: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  addressLine1: string;
  suburb: string;
  state: (typeof AU_STATES)[number];
  postcode: string;
  licenceNo: string;
  licenceClass: (typeof LICENCE_CLASSES)[number];
  licenceExpiry: string;
  nhvrAcknowledged: boolean;
};

/** UI-only chips inside the server `licence` step — one short screen each (less scroll on Cab). */
const PROFILE_CHIPS = ['details', 'licence', 'confirm'] as const;
type ProfileChipId = (typeof PROFILE_CHIPS)[number];

const PROFILE_CHIP_FIELDS: Record<ProfileChipId, readonly (keyof LicenceForm)[]> = {
  details: [
    'name',
    'phone',
    'emergencyContactName',
    'emergencyContactPhone',
    'addressLine1',
    'suburb',
    'state',
    'postcode',
  ],
  licence: ['licenceNo', 'licenceClass', 'licenceExpiry'],
  confirm: ['nhvrAcknowledged'],
};

const PROFILE_CHIP_LABEL_KEYS = {
  details: 'driverOnboarding.stepDetails',
  licence: 'driverOnboarding.stepLicence',
  confirm: 'driverOnboarding.stepConfirm',
} as const satisfies Record<ProfileChipId, string>;

function LicenceStep({
  data,
  onSaved,
  companyId,
  driverId,
  isRenewal = false,
}: {
  data: DriverOnboarding;
  onSaved: () => Promise<void>;
  companyId: string | null;
  driverId: string;
  isRenewal?: boolean;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const formTopRef = useRef<HTMLFormElement>(null);
  const [chip, setChip] = useState<ProfileChipId>(isRenewal ? 'licence' : 'details');
  const [farthestChipIdx, setFarthestChipIdx] = useState(isRenewal ? 2 : 0);
  const [licenceFile, setLicenceFile] = useState<File | null>(null);
  const [facePhotoFile, setFacePhotoFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const isLocalDriver = normalizeDriverScope(data.driver.operatingScope) === 'LOCAL';
  const [hasBfm, setHasBfm] = useState<boolean>(() => Boolean(data.driver.bfmDocument?.id));
  const [bfmFile, setBfmFile] = useState<File | null>(null);
  const [bfmError, setBfmError] = useState<string | null>(null);
  const [hasDg, setHasDg] = useState<boolean>(() => Boolean(data.driver.dgDocument?.id));
  const [dgFile, setDgFile] = useState<File | null>(null);
  const [dgError, setDgError] = useState<string | null>(null);
  const chipIdx = PROFILE_CHIPS.indexOf(chip);

  const schema = z.object({
    name: z
      .string()
      .trim()
      .min(2, t('validation.nameRequired'))
      .max(120)
      .regex(/^[\p{L}][\p{L}\s.'\-]*$/u, t('validation.nameInvalid')),
    phone: requiredPhoneSchema(t('validation.phoneRequired'), t('validation.phoneInvalid')),
    emergencyContactName: z
      .string()
      .trim()
      .min(2, t('validation.emergencyNameRequired'))
      .max(120)
      .regex(/^[\p{L}][\p{L}\s.'\-]*$/u, t('validation.nameInvalid')),
    emergencyContactPhone: requiredPhoneSchema(
      t('validation.emergencyPhoneRequired'),
      t('validation.phoneInvalid'),
    ),
    addressLine1: z.string().trim().min(3, t('validation.addressRequired')).max(200),
    suburb: z.string().trim().min(2, t('validation.suburbRequired')).max(100),
    state: z.enum(AU_STATES, { message: t('validation.stateRequired') }),
    postcode: z
      .string()
      .trim()
      .regex(/^\d{4}$/, t('validation.postcodeInvalid')),
    licenceNo: z.string().trim().min(3, t('validation.licenceNoRequired')).max(40),
    licenceClass: z.enum(LICENCE_CLASSES, {
      message: t('validation.licenceClassRequired'),
    }),
    licenceExpiry: futureDateSchema(
      t('validation.licenceExpiryRequired'),
      t('validation.licenceExpiryFuture'),
    ),
    nhvrAcknowledged: z.boolean().refine((value) => value === true, {
      message: t('validation.nhvrRequired'),
    }),
  }).superRefine((values, ctx) => {
    if (!isValidAuPostcodeForState(values.postcode, values.state)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['postcode'],
        message: auPostcodeErrorForState(values.state),
      });
    }
  });

  const regionsMeta = useQuery({
    queryKey: ['jobs', 'meta', 'regions'],
    queryFn: () => getRegionsMeta(),
    staleTime: 60_000,
  });
  const fallbackRegionState = (AU_STATES as readonly string[]).includes(
    regionsMeta.data?.enabledCodes?.[0] ?? '',
  )
    ? (regionsMeta.data!.enabledCodes[0] as (typeof AU_STATES)[number])
    : 'VIC';

  const licenceClassDefault = (LICENCE_CLASSES as readonly string[]).includes(
    data.driver.licenceClass ?? '',
  )
    ? (data.driver.licenceClass as (typeof LICENCE_CLASSES)[number])
    : 'C';
  const stateDefault = (AU_STATES as readonly string[]).includes(data.driver.state ?? '')
    ? (data.driver.state as (typeof AU_STATES)[number])
    : fallbackRegionState;
  const expiryDefault = data.driver.licenceExpiry
    ? data.driver.licenceExpiry.slice(0, 10)
    : '';

  const form = useForm<LicenceForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: data.user.name || '',
      phone: data.user.phone || '',
      emergencyContactName: data.driver.emergencyContactName || '',
      emergencyContactPhone: data.driver.emergencyContactPhone || '',
      addressLine1: data.driver.addressLine1 || '',
      suburb: data.driver.suburb || '',
      state: stateDefault,
      postcode: data.driver.postcode || '',
      licenceNo: data.driver.licenceNo || '',
      licenceClass: licenceClassDefault,
      licenceExpiry: expiryDefault,
      nhvrAcknowledged: Boolean(data.driver.nhvrAcknowledgedAt),
    },
  });

  useEffect(() => {
    const nextClass = (LICENCE_CLASSES as readonly string[]).includes(data.driver.licenceClass ?? '')
      ? (data.driver.licenceClass as (typeof LICENCE_CLASSES)[number])
      : 'C';
    const nextState = (AU_STATES as readonly string[]).includes(data.driver.state ?? '')
      ? (data.driver.state as (typeof AU_STATES)[number])
      : fallbackRegionState;
    form.reset({
      name: data.user.name || '',
      phone: data.user.phone || '',
      emergencyContactName: data.driver.emergencyContactName || '',
      emergencyContactPhone: data.driver.emergencyContactPhone || '',
      addressLine1: data.driver.addressLine1 || '',
      suburb: data.driver.suburb || '',
      state: nextState,
      postcode: data.driver.postcode || '',
      licenceNo: data.driver.licenceNo || '',
      licenceClass: nextClass,
      licenceExpiry: data.driver.licenceExpiry
        ? data.driver.licenceExpiry.slice(0, 10)
        : '',
      nhvrAcknowledged: Boolean(data.driver.nhvrAcknowledgedAt),
    });
  }, [
    data.user.name,
    data.user.phone,
    data.driver.emergencyContactName,
    data.driver.emergencyContactPhone,
    data.driver.addressLine1,
    data.driver.suburb,
    data.driver.state,
    data.driver.postcode,
    data.driver.licenceNo,
    data.driver.licenceClass,
    data.driver.licenceExpiry,
    data.driver.nhvrAcknowledgedAt,
    form,
  ]);

  const mutation = useMutation({
    mutationFn: async (values: LicenceForm) => {
      if (!companyId) {
        throw new Error(t('driverOnboarding.errorNoCompany'));
      }
      if (!licenceFile) {
        throw new Error(t('driverOnboarding.errorLicenceFileRequired'));
      }
      const uploaded = await uploadAndConfirmDocument({
        companyId,
        driverId,
        docType: 'DRIVER_LICENCE',
        file: licenceFile,
        filenameFallback: 'licence',
      });
      if (!uploaded?.id) {
        throw new Error(t('driverOnboarding.errorLicenceFileRequired'));
      }
      let facePhotoDocumentId: string | null = data.driver.facePhotoDocumentId ?? null;
      if (facePhotoFile) {
        const face = await uploadAndConfirmDocument({
          companyId,
          driverId,
          docType: 'SELFIE',
          file: facePhotoFile,
          filenameFallback: 'face-photo',
        });
        facePhotoDocumentId = face?.id ?? null;
      }
      let bfmDocumentId: string | null = hasBfm ? (data.driver.bfmDocument?.id ?? null) : null;
      if (hasBfm && bfmFile) {
        const bfm = await uploadAndConfirmDocument({
          companyId,
          driverId,
          docType: 'BFM_CERTIFICATE',
          file: bfmFile,
          filenameFallback: 'bfm-certificate',
        });
        bfmDocumentId = bfm?.id ?? null;
      }
      let dgDocumentId: string | null = hasDg ? (data.driver.dgDocument?.id ?? null) : null;
      if (hasDg && dgFile) {
        const dg = await uploadAndConfirmDocument({
          companyId,
          driverId,
          docType: 'DG_LICENCE',
          file: dgFile,
          filenameFallback: 'driver-dg-licence',
        });
        dgDocumentId = dg?.id ?? null;
      }
      return submitDriverProfile({
        name: values.name.trim(),
        phone: values.phone.trim(),
        emergencyContactName: values.emergencyContactName.trim(),
        emergencyContactPhone: values.emergencyContactPhone.trim(),
        addressLine1: values.addressLine1.trim(),
        suburb: values.suburb.trim(),
        state: values.state,
        postcode: values.postcode.trim(),
        licenceNo: values.licenceNo.trim(),
        licenceClass: values.licenceClass,
        licenceExpiry: values.licenceExpiry,
        nhvrAcknowledged: true,
        licenceDocumentId: uploaded.id,
        facePhotoDocumentId,
        bfmDocumentId,
        dgDocumentId,
      });
    },
    onSuccess: async () => {
      toast.success(t('driverOnboarding.submitSuccess'));
      await onSaved();
    },
    onError: (error) => {
      toast.error(formatLicenceSubmitError(error, getErrorDetail));
    },
  });

  function goToChip(next: ProfileChipId) {
    setChip(next);
    const idx = PROFILE_CHIPS.indexOf(next);
    setFarthestChipIdx((prev) => Math.max(prev, idx));
    requestAnimationFrame(() => {
      formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  async function continueFromChip() {
    const fields = [...PROFILE_CHIP_FIELDS[chip]];
    const ok = await form.trigger(fields, { shouldFocus: true });
    if (chip === 'licence') {
      const missingFile = !licenceFile;
      const missingBfm = hasBfm && !bfmFile && !data.driver.bfmDocument?.id;
      const missingDg = hasDg && !dgFile && !data.driver.dgDocument?.id;
      setFileError(missingFile ? t('driverOnboarding.errorLicenceFileRequired') : null);
      setBfmError(
        missingBfm
          ? t('driverOnboarding.errorBfmFileRequired', {
              defaultValue: 'Upload your BFM certificate or uncheck the BFM option.',
            })
          : null,
      );
      setDgError(
        missingDg
          ? t('driverOnboarding.errorDgFileRequired', {
              defaultValue: 'Upload your DG driver licence or uncheck the DG option.',
            })
          : null,
      );
      if (missingFile || missingBfm || missingDg || !ok) return;
    } else if (!ok) {
      return;
    }
    const nextIdx = chipIdx + 1;
    if (nextIdx < PROFILE_CHIPS.length) {
      goToChip(PROFILE_CHIPS[nextIdx]!);
    }
  }

  return (
    <form
      ref={formTopRef}
      className="mt-6"
      onSubmit={form.handleSubmit((values) => {
        if (chip !== 'confirm') {
          void continueFromChip();
          return;
        }
        const missingFile = !licenceFile;
        setFileError(missingFile ? t('driverOnboarding.errorLicenceFileRequired') : null);
        if (missingFile) {
          goToChip('licence');
          return;
        }
        mutation.mutate(values);
      })}
      noValidate
    >
      <StepChips
        className="mb-5"
        current={chip}
        steps={PROFILE_CHIPS.map((id) => ({
          id,
          label: t(PROFILE_CHIP_LABEL_KEYS[id]),
        }))}
        onStepSelect={(id) => goToChip(id as ProfileChipId)}
        canSelectStep={(_id, index) => index <= farthestChipIdx}
      />

      <div className="rounded-xl border border-clox-border bg-clox-surface p-4 sm:p-5">
        {chip === 'details' ? (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-clox-ink">
                {t('driverOnboarding.personalTitle')}
              </h2>
              <p className="mt-1 text-sm text-clox-mute">{t('driverOnboarding.personalHint')}</p>
            </div>

            <Field
              label={t('driverOnboarding.nameLabel')}
              required
              autoComplete="name"
              error={form.formState.errors.name?.message}
              {...form.register('name')}
            />
            <Field
              label={t('driverOnboarding.phoneLabel')}
              required
              type="tel"
              autoComplete="tel"
              placeholder={t('driverOnboarding.phonePlaceholder')}
              error={form.formState.errors.phone?.message}
              {...form.register('phone')}
            />
            <Field
              label={t('driverOnboarding.emergencyNameLabel')}
              required
              error={form.formState.errors.emergencyContactName?.message}
              {...form.register('emergencyContactName')}
            />
            <Field
              label={t('driverOnboarding.emergencyPhoneLabel')}
              required
              type="tel"
              placeholder={t('driverOnboarding.phonePlaceholder')}
              error={form.formState.errors.emergencyContactPhone?.message}
              {...form.register('emergencyContactPhone')}
            />
            <Field
              label={t('driverOnboarding.addressLineLabel')}
              required
              autoComplete="street-address"
              error={form.formState.errors.addressLine1?.message}
              {...form.register('addressLine1')}
            />
            <Field
              label={t('driverOnboarding.suburbLabel')}
              required
              autoComplete="address-level2"
              error={form.formState.errors.suburb?.message}
              {...form.register('suburb')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Controller
                name="state"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Select
                    label={t('driverOnboarding.stateLabel')}
                    required
                    name={field.name}
                    value={field.value}
                    onBlur={field.onBlur}
                    ref={field.ref}
                    error={fieldState.error?.message}
                    onChange={(e) => field.onChange(e.target.value)}
                  >
                    {AU_STATE_OPTIONS.map((st) => (
                      <option key={st.code} value={st.code}>
                        {st.label}
                      </option>
                    ))}
                  </Select>
                )}
              />
              <Field
                label={t('driverOnboarding.postcodeLabel')}
                required
                autoComplete="postal-code"
                inputMode="numeric"
                maxLength={4}
                error={form.formState.errors.postcode?.message}
                {...form.register('postcode')}
              />
            </div>
          </div>
        ) : null}

        {chip === 'licence' ? (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-clox-ink">
                {t('driverOnboarding.licenceTitle')}
              </h2>
              <p className="mt-1 text-sm text-clox-mute">{t('driverOnboarding.licenceHint')}</p>
            </div>

            <Field
              label={t('driverOnboarding.licenceNoLabel')}
              required
              placeholder={t('driverOnboarding.licenceNoPlaceholder')}
              error={form.formState.errors.licenceNo?.message}
              {...form.register('licenceNo')}
            />
            <Controller
              name="licenceClass"
              control={form.control}
              render={({ field, fieldState }) => (
                <Select
                  label={t('driverOnboarding.licenceClassLabel')}
                  required
                  name={field.name}
                  value={field.value}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  error={fieldState.error?.message}
                  onChange={(e) => field.onChange(e.target.value)}
                >
                  {LICENCE_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {t(`driverOnboarding.licenceClasses.${c}`)}
                    </option>
                  ))}
                </Select>
              )}
            />
            <Field
              type="date"
              label={t('driverOnboarding.licenceExpiryLabel')}
              required
              error={form.formState.errors.licenceExpiry?.message}
              {...form.register('licenceExpiry')}
              min={minDateInputValue()}
            />

            <Notice tone="info">{t('driverOnboarding.licenceUploadRequiredNotice')}</Notice>
            <FileInput
              label={t('driverOnboarding.licenceUploadLabel')}
              required
              hint={t('driverOnboarding.licenceUploadHint')}
              accept="application/pdf,image/jpeg,image/png,image/webp"
              fileName={licenceFile?.name ?? null}
              error={fileError}
              onChange={(e) => {
                const next = e.target.files?.[0] ?? null;
                setLicenceFile(next);
                setFileError(null);
              }}
            />
            <FileInput
              label={t('driverOnboarding.facePhotoUploadLabel', {
                defaultValue: 'Profile photo (optional)',
              })}
              hint={t('driverOnboarding.facePhotoUploadHint', {
                defaultValue:
                  'Clear face photo so receivers can recognise you on delivery. Separate from your licence scan.',
              })}
              accept="image/jpeg,image/png,image/webp"
              capture="user"
              fileName={facePhotoFile?.name ?? null}
              onChange={(e) => {
                const next = e.target.files?.[0] ?? null;
                setFacePhotoFile(next);
              }}
            />

            {/* Optional NHVAS BFM Certificate */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5 space-y-2.5">
              <ChoiceCheck
                checked={hasBfm}
                onChange={(e) => {
                  setHasBfm(e.target.checked);
                  if (!e.target.checked) {
                    setBfmFile(null);
                    setBfmError(null);
                  }
                }}
              >
                <span className="text-sm font-medium text-clox-ink">
                  {t('driverOnboarding.hasBfmLabel', {
                    defaultValue: 'I hold a Basic Fatigue Management (BFM) certificate',
                  })}
                </span>
              </ChoiceCheck>
              <p className="text-xs text-clox-mute">
                {isLocalDriver
                  ? t('driverOnboarding.hasBfmLocalHint', {
                      defaultValue:
                        'Optional — usually only needed for >100 km linehaul work. Local metro drivers can leave this unchecked.',
                    })
                  : t('driverOnboarding.hasBfmHint', {
                      defaultValue:
                        'Optional — only required if you drive under NHVAS BFM hours. Standard Hours drivers can leave this unchecked.',
                    })}
              </p>
              {hasBfm ? (
                <FileInput
                  className="mb-0"
                  label={t('driverOnboarding.bfmUploadLabel', {
                    defaultValue: 'BFM Certificate (PDF or photo)',
                  })}
                  required={!data.driver.bfmDocument?.id}
                  hint={
                    data.driver.bfmDocument?.id
                      ? t('driverOnboarding.docAlreadyOnFile', {
                          defaultValue: 'Certificate already on file — choose a file only to replace it.',
                        })
                      : undefined
                  }
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  fileName={bfmFile?.name ?? null}
                  error={bfmError}
                  onChange={(e) => {
                    setBfmFile(e.target.files?.[0] ?? null);
                    setBfmError(null);
                  }}
                />
              ) : null}
            </div>

            {/* Optional Dangerous Goods (DG) Driver Licence */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5 space-y-2.5">
              <ChoiceCheck
                checked={hasDg}
                onChange={(e) => {
                  setHasDg(e.target.checked);
                  if (!e.target.checked) {
                    setDgFile(null);
                    setDgError(null);
                  }
                }}
              >
                <span className="text-sm font-medium text-clox-ink">
                  {t('driverOnboarding.hasDgLabel', {
                    defaultValue: 'I hold a Dangerous Goods (DG) driver licence',
                  })}
                </span>
              </ChoiceCheck>
              <p className="text-xs text-clox-mute">
                {t('driverOnboarding.hasDgHint', {
                  defaultValue:
                    'Optional — required if you will be assigned to Dangerous Goods (ADG 7.9) loads.',
                })}
              </p>
              {hasDg ? (
                <FileInput
                  className="mb-0"
                  label={t('driverOnboarding.dgUploadLabel', {
                    defaultValue: 'Dangerous Goods (DG) Driver Licence (PDF or photo)',
                  })}
                  required={!data.driver.dgDocument?.id}
                  hint={
                    data.driver.dgDocument?.id
                      ? t('driverOnboarding.docAlreadyOnFile', {
                          defaultValue: 'Certificate already on file — choose a file only to replace it.',
                        })
                      : undefined
                  }
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  fileName={dgFile?.name ?? null}
                  error={dgError}
                  onChange={(e) => {
                    setDgFile(e.target.files?.[0] ?? null);
                    setDgError(null);
                  }}
                />
              ) : null}
            </div>
          </div>
        ) : null}

        {chip === 'confirm' ? (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-clox-ink">
                {t('driverOnboarding.confirmTitle')}
              </h2>
              <p className="mt-1 text-sm text-clox-mute">{t('driverOnboarding.confirmHint')}</p>
            </div>

            <div className="rounded-lg border border-clox-border-soft bg-[var(--clox-bg)] px-3 py-3 text-sm text-clox-mute">
              <p>
                {t('driverOnboarding.confirmSummary', {
                  name: form.watch('name') || t('dash'),
                  licenceNo: form.watch('licenceNo') || t('dash'),
                  file: licenceFile?.name ?? t('dash'),
                })}
              </p>
              <p className="mt-2">
                {t('driverOnboarding.confirmLicenceMeta', {
                  licenceClass: t(`driverOnboarding.licenceClasses.${form.watch('licenceClass')}`, {
                    defaultValue: form.watch('licenceClass'),
                  }),
                  expiry: formatCalendarDate(form.watch('licenceExpiry')),
                })}
              </p>
              <p className="mt-2">
                {t('driverOnboarding.confirmFacePhoto', {
                  defaultValue: 'Profile photo: {{file}}',
                  file: facePhotoFile?.name ?? t('driverOnboarding.facePhotoSkipped', {
                    defaultValue: 'Not uploaded (optional)',
                  }),
                })}
              </p>
            </div>

            <Controller
              name="nhvrAcknowledged"
              control={form.control}
              render={({ field, fieldState }) => (
                <ChoiceCheck
                  checked={field.value}
                  onBlur={field.onBlur}
                  name={field.name}
                  ref={field.ref}
                  error={fieldState.error?.message}
                  onChange={(e) => field.onChange(e.target.checked)}
                >
                  {t('driverOnboarding.nhvrCheckbox')}
                </ChoiceCheck>
              )}
            />

            {mutation.isError ? (
              <Notice tone="error">
                {formatLicenceSubmitError(mutation.error, getErrorDetail)}
              </Notice>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="clox-form-actions">
        {chipIdx > 0 ? (
          <Button
            type="button"
            variant="secondary"
            disabled={mutation.isPending}
            onClick={() => goToChip(PROFILE_CHIPS[chipIdx - 1]!)}
          >
            {t('back')}
          </Button>
        ) : null}
        {chip !== 'confirm' ? (
          <Button type="button" variant="cta" onClick={() => void continueFromChip()}>
            {t('continue')}
          </Button>
        ) : (
          <Button type="submit" variant="cta" disabled={mutation.isPending || !companyId}>
            {mutation.isPending ? t('submitting') : t('driverOnboarding.submitAndActivate')}
          </Button>
        )}
      </div>
    </form>
  );
}

/** Keep type import used for future steps */
export type { DriverOnboarding };
