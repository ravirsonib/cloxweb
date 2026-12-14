import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { AbnLookupButton } from '@/components/abn-lookup-button';
import {
  getDriverBlockHint,
  getFleetBlockHint,
  summarizeDriverStatuses,
  summarizeFleetStatuses,
} from '@/lib/carrier-readiness';
import { cn } from '@/lib/cn';
import {
  addCarrierVehicle,
  confirmCarrierConnect,
  createCarrierConnectManageLink,
  getCarrierOnboarding,
  getErrorDetail,
  getRegionsMeta,
  getVehicleClassesMeta,
  inviteCarrierDriver,
  openCarrierConnectManageLink,
  openDocumentContent,
  resendCarrierDriverInvite,
  setupCarrierConnect,
  submitCarrierVerification,
  updateCarrierCapabilities,
  updateCarrierProfile,
  uploadAndConfirmDocument,
  type CarrierOnboarding,
} from '@/lib/api';
import {
  DRIVER_OPERATING_SCOPES,
  driverScopeLabel,
  type DriverOperatingScope,
} from '@/lib/driver-scope';
import {
  isTrailerEquipmentClass,
  SENDER_TRAILER_BODY_OPTIONS,
  type TrailerBodyType,
} from '@/lib/trailer-equipment';
import {
  Button,
  ChoiceCheck,
  Field,
  FileInput,
  Notice,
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
  optionalNumberFromInputSchema,
  suggestedGvmKgForClass,
  suggestedTareKgForClass,
  VEHICLE_CLASSES,
} from '@/lib/validation';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import {
  defaultCombinationConfigForClass,
  requiredUnitsForVehicle,
  VEHICLE_UNIT_ROLE_LABELS,
  type VehicleUnitRoleCode,
} from '@/lib/vehicle-units';

const STEPS = [
  'profile',
  'documents',
  'connect',
  'vehicles',
  'capabilities',
  'drivers',
  'submit',
  'waiting_ops',
  'complete',
] as const;

type CarrierStepId = (typeof STEPS)[number];

const EDITABLE_STEPS: readonly CarrierStepId[] = [
  'profile',
  'documents',
  'connect',
  'vehicles',
  'capabilities',
  'drivers',
  'submit',
];

const STEP_LABEL_KEYS = {
  profile: 'carrierOnboarding.stepLegal',
  documents: 'carrierOnboarding.stepDocs',
  connect: 'carrierOnboarding.stepConnect',
  vehicles: 'carrierOnboarding.stepFleet',
  drivers: 'carrierOnboarding.stepDrivers',
  capabilities: 'carrierOnboarding.stepCaps',
  submit: 'carrierOnboarding.stepSubmit',
  waiting_ops: 'carrierOnboarding.stepOps',
  complete: 'carrierOnboarding.stepDone',
} as const satisfies Record<CarrierStepId, string>;

function isCarrierStepId(value: string): value is CarrierStepId {
  return (STEPS as readonly string[]).includes(value);
}

export function CarrierOnboardingPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['carrier', 'onboarding'],
    queryFn: () => getCarrierOnboarding(),
    enabled: role === AppRole.TRANSPORT_COMPANY,
  });
  const [viewStep, setViewStep] = useState<string | null>(null);

  const serverStep = query.data?.step;
  // Seed once for normal flow; force Payouts when server requires Connect repair
  // (BID_ELIGIBLE + payouts not ready after mock→live).
  useEffect(() => {
    if (!serverStep) return;
    setViewStep((prev) => {
      if (serverStep === 'connect' && query.data?.payoutRepairRequired) {
        return 'connect';
      }
      return prev ?? serverStep;
    });
  }, [serverStep, query.data?.payoutRepairRequired]);

  if (role !== AppRole.TRANSPORT_COMPANY) {
    return <Navigate to="/" replace />;
  }
  if (query.isLoading) return <LoadingBlock label={t('carrierOnboarding.loading')} />;
  if (query.isError || !query.data) {
    return <Notice tone="error">{getErrorDetail(query.error)}</Notice>;
  }

  const data = query.data;
  const step = viewStep ?? data.step;
  const fleetSummary = summarizeFleetStatuses(data.vehicles);
  const driverSummary = summarizeDriverStatuses(data.drivers);
  const hasExistingAssets = fleetSummary.total > 0 || driverSummary.total > 0;
  const canEditSteps =
    data.company.status === 'DRAFT' || data.company.status === 'INFO_REQUESTED';
  const serverIdx = STEPS.indexOf(isCarrierStepId(data.step) ? data.step : 'profile');
  const refresh = async () => {
    const result = await qc.fetchQuery({
      queryKey: ['carrier', 'onboarding'],
      queryFn: () => getCarrierOnboarding(),
    });
    return result;
  };
  const refreshAndGo = async (next?: CarrierOnboarding, targetStep?: CarrierStepId) => {
    if (next) {
      qc.setQueryData(['carrier', 'onboarding'], next);
    }
    const fresh = next ?? (await refresh());
    if (targetStep) {
      setViewStep(targetStep);
    } else if (fresh?.step) {
      setViewStep(fresh.step);
    }
    return fresh;
  };

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold">{t('carrierOnboarding.title')}</h1>
      <p className="mt-2 text-sm text-clox-mute">{t('carrierOnboarding.subtitle')}</p>

      <StepChips
        className="mt-4"
        current={step}
        steps={STEPS.map((id) => ({
          id,
          label: t(STEP_LABEL_KEYS[id]),
        }))}
        onStepSelect={canEditSteps ? setViewStep : undefined}
        canSelectStep={(id, index) => {
          if (!canEditSteps) return false;
          if (!EDITABLE_STEPS.includes(id as CarrierStepId)) return false;
          const connectIdx = STEPS.indexOf('connect');
          // Fleet and later stay locked until Stripe payouts are confirmed in DB.
          // Prevents skipping Payouts via step chips while Continue is still pending.
          if (
            index > connectIdx &&
            !data.company.stripeConnectPayoutsEnabled
          ) {
            return false;
          }
          // Completed steps + server current only (never ahead of server).
          return index <= serverIdx;
        }}
      />
      {canEditSteps && step !== data.step ? (
        <p className="mt-2 text-xs text-clox-mute">
          {t('carrierOnboarding.viewingPastStep')}{' '}
          <button
            type="button"
            className="font-semibold text-clox-orange hover:underline"
            onClick={() => setViewStep(data.step)}
          >
            {t('carrierOnboarding.backToCurrentStep')}
          </button>
        </p>
      ) : null}

      <div className="mt-4 rounded-xl border border-clox-border bg-clox-surface p-3 text-xs text-clox-mute">
        {t('carrierOnboarding.statusStrip', {
          statusLabel: t(`companyStatuses.${data.company.status}`, {
            defaultValue: data.company.status,
          }),
          readyLabel: data.goNoGo.canBid
            ? t('carrierOnboarding.statusReadyBid')
            : t('carrierOnboarding.statusAlmostReady'),
        })}
        {data.stripeMock ? ' · ' + t('carrierOnboarding.stripeMock') : ''}
      </div>

      {data.company.status === 'INFO_REQUESTED' ? (
        <Notice tone="warn" className="mt-4">
          {t('carrierOnboarding.opsRequestedInfo', {
            note: data.latestCase?.decisionNote ? `: ${data.latestCase.decisionNote}` : '',
          })}
        </Notice>
      ) : null}

      {step === 'profile' ? (
        <Notice tone="info" className="mt-4 text-xs">
          {t('carrierRegister.docsPrepHint', {
            defaultValue:
              'Have soft copies ready (PDF or clear photo): ABN, Public Liability & Cargo Insurance certificates, vehicle RWC/COI, bank details for payouts, and DG / BFM accreditation (if applicable).',
          })}
        </Notice>
      ) : null}

      {step === 'profile' && (
        <ProfileStep
          data={data}
          onSaved={(next) => refreshAndGo(next, 'documents')}
        />
      )}
      {step === 'documents' && (
        <DocumentsStep
          companyId={data.company.id}
          uploadedDocs={data.uploadedDocs}
          onUploaded={refresh}
          onSubmitted={() => refreshAndGo(undefined, 'connect')}
        />
      )}
      {step === 'connect' && (
        <ConnectStep
          companyId={data.company.id}
          mock={data.stripeMock}
          repairRequired={Boolean(data.payoutRepairRequired)}
          hasConnectAccount={Boolean(data.company.stripeConnectAccountId)}
          payoutsEnabled={data.company.stripeConnectPayoutsEnabled}
          onDone={() => refreshAndGo(undefined, 'vehicles')}
        />
      )}
      {step === 'vehicles' && (
        <VehiclesStep
          data={data}
          onSaved={refresh}
          onContinue={() => refreshAndGo(undefined, 'capabilities')}
        />
      )}
      {step === 'capabilities' && (
        <CapabilitiesStep
          data={data}
          onSaved={async (next) => {
            await refreshAndGo(next, 'drivers');
          }}
        />
      )}
      {step === 'drivers' && (
        <DriversStep
          data={data}
          onSaved={(next) => refreshAndGo(next, 'submit')}
        />
      )}
      {step === 'submit' && <SubmitStep data={data} onSubmitted={refreshAndGo} />}
      {step === 'waiting_ops' && (
        <Notice tone="warn" className="mt-8" title={t('waitingForOps')}>
          <p>
            {t('carrierOnboarding.waitingOpsBody', {
              status: data.latestCase?.status ?? 'OPEN',
            })}
            {data.latestCase?.decisionNote
              ? ' ' + t('carrierOnboarding.notePrefix', { note: data.latestCase.decisionNote })
              : ''}
          </p>
          <Button variant="secondary" className="mt-4" onClick={() => void query.refetch()}>
            {t('refreshStatus')}
          </Button>
        </Notice>
      )}
      {step === 'rejected' && (
        <Notice tone="error" className="mt-8">
          {t('applicationRejected')} {data.latestCase?.decisionNote}
        </Notice>
      )}
      {step === 'complete' && (
        <div className="mt-8 space-y-4">
          <Notice
            tone={data.goNoGo.canBid ? 'success' : 'warn'}
            title={
              data.goNoGo.canBid
                ? t('carrierOnboarding.bidEligibleTitle')
                : hasExistingAssets
                  ? t('carrierOnboarding.biddingPausedTitle')
                  : t('carrierOnboarding.opsApprovedNotBiddingTitle')
            }
          >
            <p>
              {data.goNoGo.canBid
                ? t('carrierOnboarding.readyStory')
                : hasExistingAssets
                  ? t('carrierOnboarding.biddingPausedBody')
                  : t('carrierOnboarding.opsApprovedNotBiddingBody')}
            </p>
            {data.goNoGo.canBid && data.goNoGo.netPayoutHint ? (
              <p className="mt-2 text-sm text-clox-mute">{data.goNoGo.netPayoutHint}</p>
            ) : null}
          </Notice>

          <ReadyChecklist
            title={t('carrierOnboarding.readyChecklistTitle')}
            items={[
              {
                id: 'ops',
                label: t('carrierOnboarding.readyOps'),
                done: data.goNoGo.opsApproved,
              },
              {
                id: 'connect',
                label: t('carrierOnboarding.readyConnect'),
                done: data.goNoGo.connectReady,
                pendingHint: t('carrierOnboarding.readyConnectPending'),
              },
              {
                id: 'fleet',
                label: t('carrierOnboarding.readyFleet'),
                done: data.goNoGo.fleetReady,
                pendingHint: getFleetBlockHint(t, fleetSummary),
              },
              {
                id: 'drivers',
                label: t('carrierOnboarding.readyDrivers'),
                done: data.goNoGo.driversReady,
                pendingHint: getDriverBlockHint(t, driverSummary),
              },
              {
                id: 'canBid',
                label: t('carrierOnboarding.readyCanBid'),
                done: data.goNoGo.canBid,
              },
            ]}
          />

          <p className="text-sm text-clox-mute">{t('carrierOnboarding.manageFleetHint')}</p>
          {data.goNoGo.canBid ? (
            <p className="text-xs text-clox-faint">{t('carrierOnboarding.readyTip')}</p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {data.goNoGo.canBid ? (
              <Link to="/market" className="clox-btn clox-btn-cta inline-flex items-center text-sm">
                {t('carrierOnboarding.browseJobsCta')}
              </Link>
            ) : !data.goNoGo.connectReady ? (
              <Button
                type="button"
                variant="cta"
                className="text-sm"
                onClick={() => setViewStep('connect')}
              >
                {t('carrierOnboarding.setupPayoutsCta')}
              </Button>
            ) : !data.goNoGo.fleetReady ? (
              <Link
                to="/carrier/fleet"
                className="clox-btn clox-btn-cta inline-flex items-center text-sm"
              >
                {fleetSummary.total > 0
                  ? t('carrierOnboarding.reviewFleetCta')
                  : t('carrierOnboarding.addTruckCta')}
              </Link>
            ) : !data.goNoGo.driversReady ? (
              <Link
                to="/carrier/drivers"
                className="clox-btn clox-btn-cta inline-flex items-center text-sm"
              >
                {driverSummary.total > 0
                  ? t('carrierOnboarding.reviewDriversCta')
                  : t('carrierOnboarding.addDriverCta')}
              </Link>
            ) : (
              <Link
                to="/carrier/fleet"
                className="clox-btn clox-btn-cta inline-flex items-center text-sm"
              >
                {t('carrierOnboarding.manageFleetCta')}
              </Link>
            )}
            {data.goNoGo.canBid ||
            !data.goNoGo.connectReady ||
            (data.goNoGo.fleetReady && !data.goNoGo.driversReady) ? (
              <Link
                to="/carrier/fleet"
                className="clox-btn clox-btn-secondary inline-flex items-center text-sm"
              >
                {t('carrierOnboarding.manageFleetCta')}
              </Link>
            ) : null}
            {data.goNoGo.canBid ||
            !data.goNoGo.connectReady ||
            !data.goNoGo.fleetReady ||
            data.goNoGo.driversReady ? (
              <Link
                to="/carrier/drivers"
                className="clox-btn clox-btn-secondary inline-flex items-center text-sm"
              >
                {t('carrierOnboarding.manageDriversCta')}
              </Link>
            ) : null}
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

type CarrierProfileForm = { legalName: string; abn: string };

function ProfileStep({
  data,
  onSaved,
}: {
  data: CarrierOnboarding;
  onSaved: (next?: CarrierOnboarding) => Promise<CarrierOnboarding | void>;
}) {
  const { t } = useTranslation();
  const regionsMeta = useQuery({
    queryKey: ['jobs', 'meta', 'regions'],
    queryFn: () => getRegionsMeta(),
    staleTime: 60_000,
  });
  const defaultRegionCode =
    data.company.homeRegionCode || regionsMeta.data?.enabledCodes?.[0] || 'VIC';
  const schema = z.object({
    legalName: z.string().trim().min(2, t('validation.legalNameRequired')),
    abn: abnSchema(t('validation.abnRequired'), t('validation.abnInvalid')),
  });
  const form = useForm<CarrierProfileForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      legalName: data.company.legalName || '',
      abn: data.company.abn || '',
    },
  });
  useEffect(() => {
    form.reset({
      legalName: data.company.legalName || '',
      abn: data.company.abn || '',
    });
  }, [data.company.legalName, data.company.abn, form]);
  const mutation = useMutation({
    mutationFn: (values: CarrierProfileForm) =>
      updateCarrierProfile({
        legalName: values.legalName.trim(),
        abn: values.abn.replace(/\s/g, ''),
        homeRegionCode: defaultRegionCode,
      }),
    onSuccess: (fresh) => onSaved(fresh),
  });
  return (
    <form
      className="mt-8"
      onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
      noValidate
    >
      <h2 className="mb-4 font-display text-lg font-semibold">{t('carrierOnboarding.profileTitle')}</h2>
      <Field
        label={t('account.legalName')}
        hint={t('account.legalNameHint')}
        required
        error={form.formState.errors.legalName?.message}
        {...form.register('legalName')}
      />
      <Field
        label={t('account.abn')}
        hint={t('account.abnHint')}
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

function pickCompanyDoc(
  docs: NonNullable<CarrierOnboarding['uploadedDocs']> | undefined,
  docType: string,
) {
  const matches = (docs ?? []).filter((d) => d.docType === docType && !d.vehicleId);
  return (
    matches.find((d) => d.status === 'UPLOADED') ??
    matches.find((d) => d.status === 'UNDER_REVIEW') ??
    matches.find((d) => d.status === 'APPROVED') ??
    matches[0]
  );
}

function DocumentsStep({
  companyId,
  uploadedDocs,
  onUploaded,
  onSubmitted,
}: {
  companyId: string;
  uploadedDocs?: CarrierOnboarding['uploadedDocs'];
  onUploaded: () => Promise<CarrierOnboarding | void>;
  onSubmitted: () => Promise<CarrierOnboarding | void>;
}) {
  const { t } = useTranslation();
  const existingPl = pickCompanyDoc(uploadedDocs, 'PUBLIC_LIABILITY');
  const existingCargo = pickCompanyDoc(uploadedDocs, 'CARGO_INSURANCE');
  const [plId, setPlId] = useState<string | null>(existingPl?.id ?? null);
  const [cargoId, setCargoId] = useState<string | null>(existingCargo?.id ?? null);
  const [message, setMessage] = useState<string | null>(
    existingPl && existingCargo ? t('carrierOnboarding.usingPreviousUploads') : null,
  );

  useEffect(() => {
    const pl = pickCompanyDoc(uploadedDocs, 'PUBLIC_LIABILITY');
    const cargo = pickCompanyDoc(uploadedDocs, 'CARGO_INSURANCE');
    if (pl?.id) setPlId(pl.id);
    if (cargo?.id) setCargoId(cargo.id);
    if (pl && cargo) {
      setMessage(t('carrierOnboarding.usingPreviousUploads'));
    }
  }, [uploadedDocs, t]);

  async function upload(docType: 'PUBLIC_LIABILITY' | 'CARGO_INSURANCE', file: File) {
    const uploaded = await uploadAndConfirmDocument({
      companyId,
      docType,
      file,
      filenameFallback: 'capture',
    });
    return uploaded.id;
  }

  const uploadPl = useMutation({
    mutationFn: async (file: File) => upload('PUBLIC_LIABILITY', file),
    onSuccess: async (id) => {
      setPlId(id);
      setMessage(t('carrierOnboarding.publicLiabilityUploaded'));
      await onUploaded();
    },
  });
  const uploadCargo = useMutation({
    mutationFn: async (file: File) => upload('CARGO_INSURANCE', file),
    onSuccess: async (id) => {
      setCargoId(id);
      setMessage(t('carrierOnboarding.cargoInsuranceUploaded'));
      await onUploaded();
    },
  });

  return (
    <div className="mt-8 space-y-4">
      <h2 className="text-lg font-semibold">{t('carrierOnboarding.docsTitle')}</h2>
      <p className="text-sm text-clox-mute">
        {t('carrierOnboarding.docsRequired', {
          docType: 'Public Liability Insurance + Cargo Insurance',
        })}
      </p>
      <p className="text-xs text-clox-faint">{t('carrierOnboarding.docsRwcFleetHint')}</p>
      {existingPl || existingCargo ? (
        <ul className="space-y-1 rounded-xl border border-clox-border bg-clox-surface p-3 text-xs text-clox-mute">
          {existingPl ? (
            <li>
              PUBLIC_LIABILITY · {existingPl.status}
              {existingPl.id ? (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="font-semibold text-clox-orange hover:underline"
                    onClick={() => {
                      void openDocumentContent(existingPl.id).catch(() => undefined);
                    }}
                  >
                    {t('documentsUpload.viewDocument')}
                  </button>
                </>
              ) : null}
            </li>
          ) : null}
          {existingCargo ? (
            <li>
              CARGO_INSURANCE · {existingCargo.status}
              {existingCargo.id ? (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="font-semibold text-clox-orange hover:underline"
                    onClick={() => {
                      void openDocumentContent(existingCargo.id).catch(() => undefined);
                    }}
                  >
                    {t('documentsUpload.viewDocument')}
                  </button>
                </>
              ) : null}
            </li>
          ) : null}
        </ul>
      ) : null}
      <FileInput
        className="mb-0"
        label={t('carrierOnboarding.publicLiability')}
        accept=".pdf,image/jpeg,image/png,image/webp"
        onChange={(e) => {
          uploadPl.reset();
          uploadCargo.reset();
          setMessage(null);
          const f = e.target.files?.[0];
          if (f) uploadPl.mutate(f);
        }}
      />
      <FileInput
        className="mb-0"
        label={t('carrierOnboarding.cargoInsurance')}
        accept=".pdf,image/jpeg,image/png,image/webp"
        onChange={(e) => {
          uploadPl.reset();
          uploadCargo.reset();
          setMessage(null);
          const f = e.target.files?.[0];
          if (f) uploadCargo.mutate(f);
        }}
      />
      {message ? <Notice tone="success">{message}</Notice> : null}
      {(uploadPl.isError || uploadCargo.isError) && (
        <Notice tone="error">
          {getErrorDetail(uploadPl.error ?? uploadCargo.error)}
        </Notice>
      )}
      <div className="clox-form-actions">
        <Button
          variant="cta"
          disabled={!plId || !cargoId}
          onClick={() => void onSubmitted()}
        >
          {t('carrierOnboarding.continueDocsSaved')}
        </Button>
      </div>
      <p className="text-xs text-clox-faint">{t('carrierOnboarding.docsSavedHint')}</p>
    </div>
  );
}

const CONNECT_PENDING_KEY = 'clox.carrier.connect.pending';

function readConnectPending(companyId: string): boolean {
  try {
    return sessionStorage.getItem(CONNECT_PENDING_KEY) === companyId;
  } catch {
    return false;
  }
}

function writeConnectPending(companyId: string) {
  try {
    sessionStorage.setItem(CONNECT_PENDING_KEY, companyId);
  } catch {
    // Ignore private-mode / blocked storage — query param + account id still work.
  }
}

function clearConnectPending() {
  try {
    sessionStorage.removeItem(CONNECT_PENDING_KEY);
  } catch {
    // ignore
  }
}

function ConnectStep({
  companyId,
  mock,
  repairRequired,
  hasConnectAccount,
  payoutsEnabled,
  onDone,
}: {
  companyId: string;
  mock: boolean;
  repairRequired?: boolean;
  hasConnectAccount: boolean;
  payoutsEnabled: boolean;
  onDone: () => Promise<CarrierOnboarding | void>;
}) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isConnectReturn =
    searchParams.get('connect') === 'return' || searchParams.get('connect') === 'mock';
  const [sessionPending, setSessionPending] = useState(() => readConnectPending(companyId));
  // Continue must survive Stripe redirect (full page reload). Rely on DB account id,
  // return query, session flag, or already-confirmed payouts — never memory alone.
  const [setupStarted, setSetupStarted] = useState(
    () =>
      hasConnectAccount ||
      isConnectReturn ||
      payoutsEnabled ||
      readConnectPending(companyId),
  );
  const [stripeUrl, setStripeUrl] = useState<string | null>(null);
  const autoConfirmTriedRef = useRef(false);

  const canConfirm =
    payoutsEnabled ||
    hasConnectAccount ||
    isConnectReturn ||
    sessionPending ||
    setupStarted;

  const beforeItems = [
    t('carrierOnboarding.connectBeforeItem1'),
    t('carrierOnboarding.connectBeforeItem2'),
    t('carrierOnboarding.connectBeforeItem3'),
    t('carrierOnboarding.connectBeforeItem4'),
    t('carrierOnboarding.connectBeforeItem5'),
  ];
  const howSteps = mock
    ? [
        t('carrierOnboarding.connectMockHow1'),
        t('carrierOnboarding.connectMockHow2'),
        t('carrierOnboarding.connectMockHow3'),
      ]
    : [
        t('carrierOnboarding.connectHow1'),
        t('carrierOnboarding.connectHow2'),
        t('carrierOnboarding.connectHow3'),
        t('carrierOnboarding.connectHow4'),
        t('carrierOnboarding.connectHow5'),
        t('carrierOnboarding.connectHow6'),
        t('carrierOnboarding.connectHow7'),
      ];

  const clearConnectQuery = () => {
    if (!searchParams.has('connect')) return;
    const next = new URLSearchParams(searchParams);
    next.delete('connect');
    setSearchParams(next, { replace: true });
  };

  const confirm = useMutation({
    mutationFn: () => confirmCarrierConnect(),
    onSuccess: async () => {
      clearConnectPending();
      setSessionPending(false);
      clearConnectQuery();
      await onDone();
    },
  });

  const manageBank = useMutation({
    mutationFn: () => createCarrierConnectManageLink('/carrier/onboarding'),
    onSuccess: (link) => {
      openCarrierConnectManageLink(link);
    },
  });

  const setup = useMutation({
    mutationFn: () => setupCarrierConnect(),
    onSuccess: (data) => {
      setSetupStarted(true);
      writeConnectPending(companyId);
      setSessionPending(true);
      if (data.mock) {
        setStripeUrl(null);
        return;
      }
      setStripeUrl(data.url);
      // Same-tab navigation: Stripe return_url / refresh_url land back in this Clox tab
      // (?connect=return), so the user always returns where they left off.
      window.location.assign(data.url);
    },
  });

  useEffect(() => {
    if (hasConnectAccount || isConnectReturn || payoutsEnabled || sessionPending) {
      setSetupStarted(true);
    }
  }, [hasConnectAccount, isConnectReturn, payoutsEnabled, sessionPending]);

  // Auto-confirm only when Stripe redirects back (?connect=return), not merely because
  // setup opened in another tab (sessionPending) — that would race before KYC finishes.
  useEffect(() => {
    if (payoutsEnabled || mock) return;
    if (!hasConnectAccount || !isConnectReturn) return;
    if (autoConfirmTriedRef.current) return;
    autoConfirmTriedRef.current = true;
    confirm.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when returning from Stripe
  }, [isConnectReturn, hasConnectAccount, payoutsEnabled, mock]);

  // Already confirmed in DB — Continue advances; auto-advance only on Stripe return.
  useEffect(() => {
    if (!payoutsEnabled || !isConnectReturn) return;
    clearConnectPending();
    clearConnectQuery();
    void onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on return when already ready
  }, [payoutsEnabled, isConnectReturn]);

  return (
    <div className="mt-8 space-y-5">
      <div>
        <h2 className="font-display text-lg font-semibold">
          {t('carrierOnboarding.connectTitle')}
        </h2>
        <p className="mt-1 text-xs font-medium text-clox-ink">
          {t('carrierOnboarding.connectUnlocksBidding')}
        </p>
        {repairRequired ? (
          <Notice tone="warn" className="mt-3">
            {t('carrierOnboarding.connectRepairNotice')}
          </Notice>
        ) : null}
        <p className="mt-2 text-sm text-clox-mute">
          {mock
            ? t('carrierOnboarding.connectMockIntro')
            : t('carrierOnboarding.connectIntro')}
        </p>
      </div>

      {!mock ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-clox-ink">
            {t('carrierOnboarding.connectBeforeTitle')}
          </h3>
          <ul className="list-disc space-y-2 pl-5 text-sm text-clox-mute">
            {beforeItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-clox-ink">
          {t('carrierOnboarding.connectHowTitle')}
        </h3>
        <ol className="list-decimal space-y-2.5 pl-5 text-sm text-clox-mute">
          {howSteps.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </div>

      {!mock ? (
        <Notice tone="info" title={t('carrierOnboarding.connectTipTitle')}>
          <p className="text-sm">{t('carrierOnboarding.connectTipBody')}</p>
        </Notice>
      ) : (
        <Notice tone="info">{t('carrierOnboarding.connectMockHint')}</Notice>
      )}

      {(setup.isError || confirm.isError || manageBank.isError) && (
        <Notice tone="error">
          {getErrorDetail(setup.error ?? confirm.error ?? manageBank.error)}
        </Notice>
      )}

      {(isConnectReturn || sessionPending) && confirm.isPending ? (
        <Notice tone="info">{t('carrierOnboarding.connectConfirming')}</Notice>
      ) : null}

      {payoutsEnabled ? (
        <Notice tone="success" title={t('carrierOnboarding.connectAlreadyReadyTitle')}>
          <p className="text-sm">{t('carrierOnboarding.connectAlreadyReadyBody')}</p>
        </Notice>
      ) : null}

      {canConfirm && !mock && !confirm.isPending && !payoutsEnabled ? (
        <Notice tone="success" title={t('carrierOnboarding.connectOpenedTitle')}>
          <p className="text-sm">{t('carrierOnboarding.connectOpenedBody')}</p>
          {stripeUrl ? (
            <p className="mt-2 text-sm">
              <a href={stripeUrl} className="font-medium text-clox-orange underline">
                {t('carrierOnboarding.connectOpenLinkAgain')}
              </a>
            </p>
          ) : null}
        </Notice>
      ) : null}

      {canConfirm && mock && !payoutsEnabled ? (
        <Notice tone="success">{t('carrierOnboarding.mockConnectReady')}</Notice>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {!payoutsEnabled ? (
          <Button
            variant={canConfirm ? 'secondary' : 'cta'}
            disabled={setup.isPending || confirm.isPending}
            onClick={() => {
              confirm.reset();
              autoConfirmTriedRef.current = false;
              setup.mutate();
            }}
          >
            {setup.isPending
              ? t('carrierOnboarding.connectOpening')
              : canConfirm
                ? t('carrierOnboarding.createConnectAccountAgain')
                : t('carrierOnboarding.createConnectAccount')}
          </Button>
        ) : !mock ? (
          <Button
            variant="secondary"
            disabled={manageBank.isPending || confirm.isPending}
            onClick={() => manageBank.mutate()}
          >
            {manageBank.isPending
              ? t('account.payoutAccountOpening', { defaultValue: 'Opening Stripe…' })
              : t('account.payoutAccountManageCta', {
                  defaultValue: 'Manage / change bank account on Stripe',
                })}
          </Button>
        ) : null}
        <Button
          variant="cta"
          disabled={confirm.isPending || (!canConfirm && !payoutsEnabled)}
          onClick={() => {
            setup.reset();
            if (payoutsEnabled) {
              clearConnectPending();
              void onDone();
              return;
            }
            confirm.mutate();
          }}
        >
          {confirm.isPending
            ? t('carrierOnboarding.connectConfirming')
            : payoutsEnabled
              ? t('continue')
              : t('carrierOnboarding.confirmPayoutsReady')}
        </Button>
      </div>
      {!canConfirm && !payoutsEnabled ? (
        <p className="text-xs text-clox-faint">{t('carrierOnboarding.connectConfirmHint')}</p>
      ) : null}
    </div>
  );
}

type VehicleForm = {
  label: string;
  registration: string;
  vehicleClass: string;
  combinationConfig: 'NONE' | 'SEMI' | 'BDOUBLE' | 'RT_DOUBLE' | 'RT_TRIPLE';
  trailerBodyType: '' | TrailerBodyType;
  hasMezzanineFloor: boolean;
  tareKg: number;
  gvmKg: number;
  gcmKg?: number;
};

function VehiclesStep({
  data,
  onSaved,
  onContinue,
}: {
  data: CarrierOnboarding;
  onSaved: () => Promise<CarrierOnboarding | void>;
  onContinue: () => Promise<CarrierOnboarding | void>;
}) {
  const { t } = useTranslation();
  const [rwcMsg, setRwcMsg] = useState<string | null>(null);
  const [rwcFile, setRwcFile] = useState<File | null>(null);
  const [unitRwcFiles, setUnitRwcFiles] = useState<
    Partial<Record<VehicleUnitRoleCode, File | null>>
  >({});
  const [useSingleCombinedDoc, setUseSingleCombinedDoc] = useState(false);
  const [unitRegs, setUnitRegs] = useState<Partial<Record<VehicleUnitRoleCode, string>>>({});
  const [rwcFormError, setRwcFormError] = useState<string | null>(null);
  const addSubmitLockRef = useRef(false);
  const schema = z
    .object({
      label: z.string().trim().min(1, t('validation.vehicleLabelRequired')),
      registration: z.string().trim().min(2, t('validation.registrationRequired')).max(20),
      vehicleClass: z.string().min(1, t('validation.vehicleClassRequired')),
      combinationConfig: z.enum(['NONE', 'SEMI', 'BDOUBLE', 'RT_DOUBLE', 'RT_TRIPLE']),
      trailerBodyType: z
        .enum(['', 'TAUTLINER', 'PANTECH', 'DROP_DECK', 'FLATBED', 'REEFER', 'CONTAINER'])
        .default(''),
      hasMezzanineFloor: z.boolean().default(false),
      tareKg: z
        .number({ message: t('validation.tareKgRequired') })
        .int()
        .positive(t('validation.tareKgPositive'))
        .max(100_000),
      gvmKg: z
        .number({ message: t('validation.gvmKgRequired') })
        .int()
        .positive(t('validation.gvmKgPositive'))
        .max(200_000),
      gcmKg: optionalNumberFromInputSchema(300_000),
    })
    .superRefine((values, ctx) => {
      if (values.tareKg >= values.gvmKg) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['tareKg'],
          message: t('validation.tareLessThanGvm'),
        });
      }
      if (values.gcmKg != null && values.gcmKg < values.gvmKg) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gcmKg'],
          message: t('fleet.gcmKgHint'),
        });
      }
    });

  const vehicleClassesQuery = useQuery({
    queryKey: ['jobs', 'meta', 'vehicle-classes'],
    queryFn: () => getVehicleClassesMeta(),
  });

  const form = useForm<VehicleForm>({
    resolver: zodResolver(schema) as Resolver<VehicleForm>,
    defaultValues: {
      label: t('carrierOnboarding.primaryTruckLabel'),
      registration: '',
      vehicleClass: 'RIGID_1_2T',
      combinationConfig: 'NONE',
      trailerBodyType: '',
      hasMezzanineFloor: false,
      tareKg: suggestedTareKgForClass('RIGID_1_2T'),
      gvmKg: suggestedGvmKgForClass('RIGID_1_2T'),
      gcmKg: undefined,
    },
  });
  const watchedClass = form.watch('vehicleClass');
  const watchedConfig = form.watch('combinationConfig');
  const setValue = form.setValue;
  useEffect(() => {
    if (!watchedClass) return;
    const gvm =
      vehicleClassesQuery.data?.suggestedGvmKg?.[watchedClass] ??
      suggestedGvmKgForClass(watchedClass);
    const tare =
      vehicleClassesQuery.data?.suggestedTareKg?.[watchedClass] ??
      suggestedTareKgForClass(watchedClass);
    setValue('gvmKg', gvm);
    setValue('tareKg', tare);
    setValue('combinationConfig', defaultCombinationConfigForClass(watchedClass));
    setUnitRegs({});
    setUnitRwcFiles({});
    setUseSingleCombinedDoc(false);
  }, [watchedClass, setValue, vehicleClassesQuery.data]);

  const formRequiredRoles = requiredUnitsForVehicle(
    watchedClass,
    watchedClass === 'ROAD_TRAIN'
      ? watchedConfig === 'RT_TRIPLE'
        ? 'RT_TRIPLE'
        : 'RT_DOUBLE'
      : defaultCombinationConfigForClass(watchedClass),
  );
  const formTrailerRoles = formRequiredRoles.filter((r) => r !== 'POWERED');

  async function uploadRwcForVehicle(
    vehicleId: string,
    file: File,
    opts?: { vehicleUnitId?: string; vehicleUnitRole?: VehicleUnitRoleCode },
  ) {
    await uploadAndConfirmDocument({
      companyId: data.company.id,
      docType: 'RWC',
      file,
      vehicleId,
      vehicleUnitId: opts?.vehicleUnitId,
      vehicleUnitRole: opts?.vehicleUnitRole,
      filenameFallback: 'rwc',
    });
  }

  const mutation = useMutation({
    mutationFn: async (values: VehicleForm) => {
      const rwcUpload = rwcFile;
      const unitFilesSnap = { ...unitRwcFiles };
      const unitRegsSnap = { ...unitRegs };
      if (!rwcUpload) {
        throw new Error(t('fleet.rwcRequiredError'));
      }
      const config =
        values.vehicleClass === 'ROAD_TRAIN'
          ? values.combinationConfig === 'RT_TRIPLE'
            ? 'RT_TRIPLE'
            : 'RT_DOUBLE'
          : defaultCombinationConfigForClass(values.vehicleClass);
      const roles = requiredUnitsForVehicle(values.vehicleClass, config);
      for (const role of roles) {
        if (role === 'POWERED') continue;
        if (!(unitRegsSnap[role] ?? '').trim()) {
          throw new Error(t('fleet.unitRegoRequired', { unit: VEHICLE_UNIT_ROLE_LABELS[role] }));
        }
        if (!useSingleCombinedDoc && !unitFilesSnap[role]) {
          throw new Error(t('fleet.unitRwcRequired', { unit: VEHICLE_UNIT_ROLE_LABELS[role] }));
        }
      }
      // Persist vehicle first so a later RWC/network failure does not look like
      // "add failed" after refresh (vehicle already exists).
      const payload = {
        label: values.label,
        registration: values.registration,
        vehicleClass: values.vehicleClass,
        combinationConfig: config,
        ...(isTrailerEquipmentClass(values.vehicleClass) && values.trailerBodyType
          ? { trailerBodyType: values.trailerBodyType }
          : {}),
        ...(isTrailerEquipmentClass(values.vehicleClass)
          ? { hasMezzanineFloor: Boolean(values.hasMezzanineFloor) }
          : {}),
        units: roles.map((role) => ({
          role,
          registration:
            role === 'POWERED'
              ? values.registration.trim().toUpperCase()
              : (unitRegsSnap[role] ?? '').trim().toUpperCase(),
          label: VEHICLE_UNIT_ROLE_LABELS[role],
        })),
        tareKg: values.tareKg,
        gvmKg: values.gvmKg,
        ...(values.gcmKg != null && !Number.isNaN(values.gcmKg)
          ? { gcmKg: values.gcmKg }
          : {}),
      };
      let onboarding;
      let preferredVehicleId: string | null = null;
      try {
        onboarding = await addCarrierVehicle(payload);
        preferredVehicleId = onboarding.vehicleId ?? null;
      } catch (err) {
        const data =
          err && typeof err === 'object' && 'data' in err
            ? (err as { data?: { code?: string; existingVehicleId?: string } }).data
            : undefined;
        if (data?.code !== 'VEHICLE_REGISTRATION_EXISTS' || !data.existingVehicleId) {
          throw err;
        }
        preferredVehicleId = data.existingVehicleId;
        onboarding = await getCarrierOnboarding();
      }
      const rego = values.registration.trim().toUpperCase();
      const createdId =
        (preferredVehicleId &&
        onboarding.vehicles.some((v) => v.id === preferredVehicleId)
          ? preferredVehicleId
          : null) ??
        onboarding.vehicleId ??
        onboarding.vehicles.find(
          (v) => (v.registration ?? '').toUpperCase() === rego && !v.hasRwc,
        )?.id ??
        onboarding.vehicles.find((v) => (v.registration ?? '').toUpperCase() === rego)?.id;
      if (!createdId) {
        throw new Error(t('fleet.rwcRequiredError'));
      }
      const existing = onboarding.vehicles.find((v) => v.id === createdId);
      const unitsSnap = existing?.compliance?.units ?? [];
      try {
        for (const role of roles) {
          const unit = unitsSnap.find((u) => u.role === role);
          const already = unit?.rwc?.state && unit.rwc.state !== 'MISSING';
          if (already || (role === 'POWERED' && existing?.hasRwc && roles.length === 1)) {
            continue;
          }
          const file =
            role === 'POWERED' || useSingleCombinedDoc ? rwcUpload : unitFilesSnap[role];
          if (!file) continue;
          await uploadRwcForVehicle(createdId, file, {
            vehicleUnitId: unit?.id ?? undefined,
            vehicleUnitRole: role,
          });
        }
      } catch (err) {
        const detail = getErrorDetail(err);
        throw new Error(t('carrierOnboarding.vehicleSavedRwcFailed', { detail }));
      }
      return onboarding;
    },
    onSuccess: async () => {
      form.reset({
        label: t('carrierOnboarding.primaryTruckLabel'),
        registration: '',
        vehicleClass: 'RIGID_1_2T',
        combinationConfig: 'NONE',
        tareKg: suggestedTareKgForClass('RIGID_1_2T'),
        gvmKg: suggestedGvmKgForClass('RIGID_1_2T'),
        gcmKg: undefined,
      });
      setRwcFile(null);
      setUnitRwcFiles({});
      setUnitRegs({});
      setRwcFormError(null);
      setRwcMsg(t('carrierOnboarding.rwcUploaded'));
      await onSaved();
    },
    onError: async (error) => {
      // Refresh so a persisted vehicle appears even when RWC/network failed.
      try {
        await onSaved();
      } catch {
        /* ignore refresh errors */
      }
      setRwcFormError(getErrorDetail(error));
    },
  });

  const activeVehicles = data.vehicles.filter((v) => v.status === 'ACTIVE');
  const allActiveHaveRwc =
    activeVehicles.length > 0 &&
    activeVehicles.every((v) => {
      const aggregate = v.compliance?.aggregate?.state;
      if (aggregate) return aggregate !== 'MISSING' && aggregate !== 'EXPIRED';
      return Boolean(v.hasRwc);
    });

  return (
    <div className="mt-8 space-y-4">
      <h2 className="text-lg font-semibold">{t('carrierOnboarding.fleetTitle')}</h2>
      <p className="mt-1 text-xs font-medium text-clox-ink">
        {t('carrierOnboarding.fleetUnlocksBidding')}
      </p>
      <p className="text-sm text-clox-mute">{t('carrierOnboarding.fleetRwcHint')}</p>
      {data.vehicles.length > 0 ? (
        <ul className="space-y-2 text-sm text-clox-mute">
          {data.vehicles.map((v) => (
            <li key={v.id} className="rounded-xl border border-clox-border p-3">
              <p className="font-mono text-xs">
                {v.registration} · {v.vehicleClass} · {v.label}
                {v.compliance?.aggregate?.label
                  ? ` · ${v.compliance.aggregate.label}`
                  : v.hasRwc
                    ? ` · ${t('carrierOnboarding.rwcOnFile')}`
                    : ''}
              </p>
              {(v.compliance?.units?.length ?? 0) > 1 ? (
                <ul className="mt-2 space-y-2">
                  {v.compliance!.units.map((u) => (
                    <li key={u.role} className="text-xs text-clox-mute">
                      <span className="font-medium text-clox-ink">
                        {u.label} · {u.registration ?? t('dash')} · {u.rwc.state}
                      </span>
                      {u.rwc.documentId ? (
                        <Button
                          type="button"
                          variant="secondary"
                          className="ml-2"
                          onClick={() => {
                            void openDocumentContent(u.rwc.documentId!).catch((err) =>
                              setRwcFormError(getErrorDetail(err)),
                            );
                          }}
                        >
                          {t('fleet.rwcView')}
                        </Button>
                      ) : (
                        <FileInput
                          className="mt-1 mb-0"
                          label={t('fleet.unitRwcLabel', { unit: u.label })}
                          accept=".pdf,image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            setRwcFormError(null);
                            void uploadRwcForVehicle(v.id, f, {
                              vehicleUnitId: u.id ?? undefined,
                              vehicleUnitRole: u.role,
                            })
                              .then(async () => {
                                setRwcMsg(t('carrierOnboarding.rwcUploaded'));
                                await onSaved();
                              })
                              .catch((err) => setRwcFormError(getErrorDetail(err)));
                          }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <>
                  {v.hasRwc && v.rwcDocumentId ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="mt-2"
                      onClick={() => {
                        void openDocumentContent(v.rwcDocumentId!).catch((err) =>
                          setRwcFormError(getErrorDetail(err)),
                        );
                      }}
                    >
                      {t('fleet.rwcView')}
                    </Button>
                  ) : null}
                  {!v.hasRwc ? (
                    <FileInput
                      className="mt-2 mb-0"
                      label={`${t('carrierOnboarding.rwc')} (${t('carrierOnboarding.rwcPerVehicle')})`}
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        setRwcFormError(null);
                        void uploadRwcForVehicle(v.id, f)
                          .then(async () => {
                            setRwcMsg(t('carrierOnboarding.rwcUploaded'));
                            await onSaved();
                          })
                          .catch((err) => setRwcFormError(getErrorDetail(err)));
                      }}
                    />
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {rwcMsg ? (
        <Notice tone="success">{rwcMsg}</Notice>
      ) : null}
      {activeVehicles.length > 0 && !allActiveHaveRwc ? (
        <Notice tone="warn">{t('carrierOnboarding.fleetRwcRequired')}</Notice>
      ) : null}
      <form
        className="space-y-0"
        onSubmit={form.handleSubmit((values) => {
          if (addSubmitLockRef.current || mutation.isPending) return;
          if (!rwcFile) {
            setRwcFormError(t('fleet.rwcRequiredError'));
            return;
          }
          setRwcFormError(null);
          addSubmitLockRef.current = true;
          mutation.mutate(values, {
            onSettled: () => {
              addSubmitLockRef.current = false;
            },
          });
        })}
        noValidate
      >
        <div className="space-y-4">
          {/* Section 1: Prime Vehicle details, registration & COI */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 space-y-3">
            <div>
              <p className="font-display text-sm font-semibold text-clox-ink">
                {t('fleet.primeVehicleSectionTitle', {
                  defaultValue: '1. Prime Vehicle Details & COI',
                })}
              </p>
              <p className="mt-0.5 text-[11px] text-clox-mute">
                {t('fleet.coiStateHelper', {
                  defaultValue:
                    'Certificate of Inspection (COI) required — upload your official state heavy-vehicle certificate (QLD COI / VIC RWC / NSW HVIS). One active certificate per unit.',
                })}
              </p>
            </div>
            <Field
              label={t('carrierOnboarding.placeholderLabel')}
              required
              error={form.formState.errors.label?.message}
              {...form.register('label')}
            />
            <Select
              label={t('validation.vehicleClassLabel')}
              required
              error={form.formState.errors.vehicleClass?.message}
              value={form.watch('vehicleClass')}
              {...form.register('vehicleClass')}
            >
              {(
                vehicleClassesQuery.data?.classes ??
                VEHICLE_CLASSES.map((c) => ({ code: c, name: c }))
              ).map((cls) => (
                <option key={cls.code} value={cls.code}>
                  {cls.name || cls.code}
                </option>
              ))}
            </Select>
            {watchedClass === 'ROAD_TRAIN' ? (
              <Select
                label={t('fleet.roadTrainConfigLabel')}
                hint={t('fleet.roadTrainConfigHint')}
                value={form.watch('combinationConfig')}
                {...form.register('combinationConfig')}
              >
                <option value="RT_DOUBLE">{t('fleet.roadTrainDouble')}</option>
                <option value="RT_TRIPLE">{t('fleet.roadTrainTriple')}</option>
              </Select>
            ) : null}
            {isTrailerEquipmentClass(watchedClass) ? (
              <div className="space-y-2.5 rounded-clox-sm border border-clox-border bg-clox-surface-alt/40 p-3">
                <Select
                  label={t('fleet.trailerBodyTypeLabel', {
                    defaultValue: 'Trailer Body Type (Semi / B-Double)',
                  })}
                  value={form.watch('trailerBodyType')}
                  onChange={(e) =>
                    form.setValue('trailerBodyType', e.target.value as '' | TrailerBodyType, {
                      shouldDirty: true,
                    })
                  }
                >
                  <option value="">
                    {t('fleet.trailerBodyStandard', { defaultValue: 'Standard / Any' })}
                  </option>
                  {SENDER_TRAILER_BODY_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
                <ChoiceCheck
                  checked={Boolean(form.watch('hasMezzanineFloor'))}
                  onChange={(e) =>
                    form.setValue('hasMezzanineFloor', e.target.checked, { shouldDirty: true })
                  }
                >
                  <span className="text-xs font-medium text-clox-ink">
                    {t('fleet.hasMezzanineFloorLabel', {
                      defaultValue: 'Equipped with Mezzanine Floor (Mezz Decks)',
                    })}
                  </span>
                </ChoiceCheck>
              </div>
            ) : null}
            <Field
              type="number"
              label={t('fleet.gvmKgLabel')}
              hint={t('fleet.gvmKgHint')}
              required
              error={form.formState.errors.gvmKg?.message}
              {...form.register('gvmKg', { valueAsNumber: true })}
            />
            <Field
              type="number"
              label={t('fleet.tareKgLabel')}
              hint={t('fleet.tareKgHint')}
              required
              error={form.formState.errors.tareKg?.message}
              {...form.register('tareKg', { valueAsNumber: true })}
            />
            <Field
              type="number"
              label={t('fleet.gcmKgLabel')}
              hint={t('fleet.gcmKgHint')}
              error={form.formState.errors.gcmKg?.message}
              {...form.register('gcmKg', { valueAsNumber: true })}
            />
            <Field
              label={t('fleet.primeRegoLabel', {
                defaultValue: 'Vehicle Registration',
              })}
              required
              error={form.formState.errors.registration?.message}
              {...form.register('registration')}
            />
            <FileInput
              className="mb-0"
              label={
                <>
                  {t('fleet.unitCoiLabel', {
                    unit: VEHICLE_UNIT_ROLE_LABELS.POWERED,
                    defaultValue: `${VEHICLE_UNIT_ROLE_LABELS.POWERED} — Certificate of Inspection (COI)`,
                  })}{' '}
                  <span className="text-[var(--status-danger)]">*</span>
                </>
              }
              accept=".pdf,image/jpeg,image/png,image/webp"
              fileName={rwcFile?.name ?? null}
              onChange={(e) => {
                setRwcFile(e.target.files?.[0] ?? null);
                setRwcFormError(null);
              }}
            />
          </div>

          {/* Section 2: Separate Trailer Windows */}
          {formTrailerRoles.length > 0 ? (
            <div className="space-y-3">
              <div>
                <p className="font-display text-sm font-semibold text-clox-ink">
                  {t('fleet.trailersSectionTitle', {
                    defaultValue: '2. Trailer Details & COI Certificates',
                  })}
                </p>
                <p className="mt-0.5 text-[11px] text-clox-mute">{t('fleet.multiUnitHint')}</p>
              </div>
              <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
                <ChoiceCheck
                  checked={useSingleCombinedDoc}
                  onChange={(e) => {
                    setUseSingleCombinedDoc(e.target.checked);
                    setRwcFormError(null);
                  }}
                >
                  <span className="text-xs font-semibold text-clox-ink">
                    One combined document covers all units (e.g. NHVAS Maintenance Accreditation or fleet schedule)
                  </span>
                  <span className="block text-[11px] text-clox-mute">
                    Each unit still requires its own Australian registration plate below, but your primary document will apply to all units.
                  </span>
                </ChoiceCheck>
              </div>
              {formTrailerRoles.map((role) => (
                <div
                  key={role}
                  className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4 space-y-3"
                >
                  <p className="font-display text-xs font-semibold uppercase tracking-wide text-clox-ink">
                    {VEHICLE_UNIT_ROLE_LABELS[role]}
                  </p>
                  <Field
                    label={t('fleet.unitRegoLabel', { unit: VEHICLE_UNIT_ROLE_LABELS[role] })}
                    required
                    value={unitRegs[role] ?? ''}
                    onChange={(e) => {
                      setUnitRegs((prev) => ({ ...prev, [role]: e.target.value }));
                      setRwcFormError(null);
                    }}
                  />
                  {!useSingleCombinedDoc ? (
                  <FileInput
                    className="mb-0"
                    label={
                      <>
                        {t('fleet.unitCoiLabel', {
                          unit: VEHICLE_UNIT_ROLE_LABELS[role],
                          defaultValue: `${VEHICLE_UNIT_ROLE_LABELS[role]} — Certificate of Inspection (COI)`,
                        })}{' '}
                        <span className="text-[var(--status-danger)]">*</span>
                      </>
                    }
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    fileName={unitRwcFiles[role]?.name ?? null}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      setUnitRwcFiles((prev) => ({ ...prev, [role]: file }));
                      setRwcFormError(null);
                    }}
                  />
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
        {rwcFormError || mutation.isError ? (
          <Notice tone="error" className="mb-0">
            {rwcFormError ?? getErrorDetail(mutation.error)}
          </Notice>
        ) : null}
        <div className="clox-form-actions">
          <Button type="submit" variant="cta" disabled={mutation.isPending}>
            {mutation.isPending ? t('saving') : t('carrierOnboarding.addVehicle')}
          </Button>
          {allActiveHaveRwc ? (
            <Button type="button" variant="secondary" onClick={() => void onContinue()}>
              {t('continue')}
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

type DriverInviteForm = {
  name: string;
  email: string;
  operatingScope: DriverOperatingScope;
};

function DriversStep({
  data,
  onSaved,
}: {
  data: CarrierOnboarding;
  onSaved: (next?: CarrierOnboarding) => Promise<CarrierOnboarding | void>;
}) {
  const { t } = useTranslation();
  const [lastInvite, setLastInvite] = useState<{
    inviteUrl: string;
    debugToken?: string;
    mailSkipped: boolean;
  } | null>(null);
  const schema = z.object({
    name: z.string().trim().min(2, t('validation.driverNameRequired')).max(120),
    email: z
      .string()
      .trim()
      .min(1, t('validation.driverEmailRequired'))
      .email(t('validation.emailInvalid')),
    operatingScope: z.enum(DRIVER_OPERATING_SCOPES),
  });
  const form = useForm<DriverInviteForm>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', email: '', operatingScope: 'BOTH' },
  });
  const mutation = useMutation({
    mutationFn: (values: DriverInviteForm) =>
      inviteCarrierDriver({
        email: values.email,
        name: values.name,
        operatingScope: values.operatingScope,
      }),
    onSuccess: async (res) => {
      if (res.invite) {
        setLastInvite({
          inviteUrl: res.invite.inviteUrl,
          debugToken: res.invite.debugToken,
          mailSkipped: res.invite.mailSkipped,
        });
      }
      form.reset({ name: '', email: '', operatingScope: 'BOTH' });
      await onSaved(res);
    },
  });
  const resend = useMutation({
    mutationFn: (driverId: string) => resendCarrierDriverInvite(driverId),
    onSuccess: (res) => {
      setLastInvite({
        inviteUrl: res.inviteUrl,
        debugToken: res.debugToken,
        mailSkipped: res.mailSkipped,
      });
    },
  });
  const inviting = mutation.isPending;
  const busy = inviting || resend.isPending;
  return (
    <div className="relative mt-8 space-y-4" aria-busy={busy || undefined}>
      {inviting ? (
        <div
          className="clox-dialog-backdrop"
          role="status"
          aria-live="polite"
          aria-label={t('drivers.inviting')}
        >
          <div className="clox-dialog max-w-sm">
            <LoadingBlock label={t('drivers.inviting')} />
          </div>
        </div>
      ) : null}
      <h2 className="font-display text-lg font-semibold">{t('carrierOnboarding.driversTitle')}</h2>
      <p className="mt-1 text-xs font-medium text-clox-ink">
        {t('carrierOnboarding.driversUnlocksBidding')}
      </p>
      <p className="text-sm text-clox-mute">{t('carrierOnboarding.driversHint')}</p>
      {data.drivers.length > 0 ? (
        <ul className="space-y-2 text-sm text-clox-mute">
          {data.drivers.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span>
                {d.email} · {d.status}
              </span>
              {d.status === 'INVITED' ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => resend.mutate(d.id)}
                >
                  {t('carrierOnboarding.resend')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <form
        onSubmit={form.handleSubmit((values) => {
          if (busy) return;
          mutation.mutate(values);
        })}
        noValidate
      >
        <fieldset disabled={busy} className="min-w-0 border-0 p-0">
          <Field
            label={t('carrierOnboarding.placeholderDriverName')}
            required
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <Field
            type="email"
            label={t('carrierOnboarding.placeholderDriverEmail')}
            required
            error={form.formState.errors.email?.message}
            {...form.register('email')}
          />
          <Select
            label={t('drivers.scopeLabel', { defaultValue: 'Operating scope' })}
            hint={t('drivers.scopeHint', {
              defaultValue:
                'Helps filter drivers for metro (≤100 km) vs linehaul/interstate (100 km+) work. You can change this anytime.',
            })}
            {...form.register('operatingScope')}
          >
            {DRIVER_OPERATING_SCOPES.map((scope) => (
              <option key={scope} value={scope}>
                {driverScopeLabel(t, scope)}
              </option>
            ))}
          </Select>
          {mutation.isError ? (
            <Notice tone="error" className="mb-4">
              {getErrorDetail(mutation.error)}
            </Notice>
          ) : null}
          {resend.isError ? (
            <Notice tone="error" className="mb-4">
              {getErrorDetail(resend.error)}
            </Notice>
          ) : null}
          {lastInvite ? (
            <Notice tone="info" className="mb-4" title={t('carrierOnboarding.inviteUrlLabel')}>
              <a className="break-all text-clox-orange underline" href={lastInvite.inviteUrl}>
                {lastInvite.inviteUrl}
              </a>
              {lastInvite.mailSkipped && lastInvite.debugToken ? (
                <p className="mt-2">
                  {t('carrierOnboarding.smtpSkippedDebugToken', { token: lastInvite.debugToken })}
                </p>
              ) : null}
            </Notice>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="cta" disabled={busy}>
              {inviting ? t('drivers.inviting') : t('carrierOnboarding.inviteDriver')}
            </Button>
            {data.drivers.length >= 1 ? (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void onSaved()}>
                {t('continue')}
              </Button>
            ) : null}
          </div>
        </fieldset>
      </form>
    </div>
  );
}

function CapabilitiesStep({
  data,
  onSaved,
}: {
  data: CarrierOnboarding;
  onSaved: (next?: CarrierOnboarding) => Promise<void>;
}) {
  const { t } = useTranslation();
  const regionsMeta = useQuery({
    queryKey: ['jobs', 'meta', 'regions'],
    queryFn: () => getRegionsMeta(),
    staleTime: 60_000,
  });
  const enabledRegionSet = regionsMeta.data?.enabledCodes
    ? new Set(regionsMeta.data.enabledCodes.map((c) => c.toUpperCase()))
    : null;
  const defaultRegionCode =
    data.company.homeRegionCode || regionsMeta.data?.enabledCodes?.[0] || 'VIC';
  const existingDg = (data.uploadedDocs ?? []).find(
    (d) =>
      d.docType === 'DG_LICENCE' &&
      !d.vehicleId &&
      (d.status === 'UPLOADED' || d.status === 'UNDER_REVIEW' || d.status === 'APPROVED'),
  );
  const [dg, setDg] = useState(data.company.capabilities.includes('DG'));
  const [reefer, setReefer] = useState(data.company.capabilities.includes('REEFER'));
  const [oversize, setOversize] = useState(data.company.capabilities.includes('OVERSIZE'));
  const [tailLift, setTailLift] = useState(
    data.company.capabilities.length === 0 || data.company.capabilities.includes('TAIL_LIFT'),
  );
  const [serviceRegions, setServiceRegions] = useState<string[]>(() =>
    Array.from(
      new Set([
        ...(data.company.serviceRegionCodes?.length
          ? data.company.serviceRegionCodes
          : [defaultRegionCode]),
        ...(data.company.homeRegionCode ? [data.company.homeRegionCode] : []),
      ]),
    ),
  );
  const [dgDocId, setDgDocId] = useState<string | null>(existingDg?.id ?? null);
  const [dgMsg, setDgMsg] = useState<string | null>(
    existingDg ? t('carrierOnboarding.dgLicenceUploaded') : null,
  );
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setDg(data.company.capabilities.includes('DG'));
    setReefer(data.company.capabilities.includes('REEFER'));
    setOversize(data.company.capabilities.includes('OVERSIZE'));
    setTailLift(
      data.company.capabilities.length === 0 || data.company.capabilities.includes('TAIL_LIFT'),
    );
    setServiceRegions(
      Array.from(
        new Set([
          ...(data.company.serviceRegionCodes?.length
            ? data.company.serviceRegionCodes
            : [defaultRegionCode]),
          ...(data.company.homeRegionCode ? [data.company.homeRegionCode] : []),
        ]),
      ),
    );
    const dgDoc = (data.uploadedDocs ?? []).find(
      (d) =>
        d.docType === 'DG_LICENCE' &&
        !d.vehicleId &&
        (d.status === 'UPLOADED' || d.status === 'UNDER_REVIEW' || d.status === 'APPROVED'),
    );
    setDgDocId(dgDoc?.id ?? null);
    setDgMsg(dgDoc ? t('carrierOnboarding.dgLicenceUploaded') : null);
  }, [
    data.company.capabilities,
    data.company.serviceRegionCodes,
    data.company.homeRegionCode,
    defaultRegionCode,
    data.uploadedDocs,
    t,
  ]);

  async function uploadDgLicence(file: File) {
    const uploaded = await uploadAndConfirmDocument({
      companyId: data.company.id,
      docType: 'DG_LICENCE',
      file,
      filenameFallback: 'dg',
    });
    return uploaded.id;
  }

  const mutation = useMutation({
    mutationFn: async () => {
      if (dg && !dgDocId) {
        throw new Error(t('carrierOnboarding.dgLicenceRequired'));
      }
      const capabilities = [
        ...(dg ? (['DG'] as const) : []),
        ...(reefer ? (['REEFER'] as const) : []),
        ...(oversize ? (['OVERSIZE'] as const) : []),
        ...(tailLift ? (['TAIL_LIFT'] as const) : []),
      ];
      return updateCarrierCapabilities({
        capabilities,
        serviceRegionCodes:
          serviceRegions.length > 0
            ? serviceRegions
            : [defaultRegionCode],
      });
    },
    onSuccess: async (next) => {
      setFormError(null);
      setDgMsg(t('carrierOnboarding.capabilitiesSaved'));
      await onSaved(next);
    },
    onError: (error) => setFormError(getErrorDetail(error)),
  });

  return (
    <form
      className="mt-8 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (dg && !dgDocId) {
          setFormError(t('carrierOnboarding.dgLicenceRequired'));
          return;
        }
        setFormError(null);
        mutation.mutate();
      }}
    >
      <h2 className="text-lg font-semibold">{t('carrierOnboarding.capabilitiesTitle')}</h2>
      <div className="space-y-3">
        <ChoiceCheck checked={tailLift} onChange={(e) => setTailLift(e.target.checked)}>
          {t('carrierOnboarding.capTailLift')}
        </ChoiceCheck>
        <ChoiceCheck checked={reefer} onChange={(e) => setReefer(e.target.checked)}>
          {t('carrierOnboarding.capReefer')}
        </ChoiceCheck>
        <ChoiceCheck
          checked={dg}
          onChange={(e) => {
            setDg(e.target.checked);
            setFormError(null);
          }}
        >
          {t('carrierOnboarding.capDangerousGoods')}
        </ChoiceCheck>
        {dg ? (
          <div className="rounded-xl border border-clox-border bg-clox-surface-alt p-3">
            <p className="text-xs font-semibold text-clox-ink">
              {t('carrierOnboarding.dgLicenceLabel')}{' '}
              <span className="text-[var(--status-danger)]">*</span>
            </p>
            <p className="mt-1 text-xs text-clox-faint">{t('carrierOnboarding.dgLicenceHint')}</p>
            <FileInput
              className="mt-3 mb-0"
              accept=".pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setFormError(null);
                void uploadDgLicence(f)
                  .then((id) => {
                    setDgDocId(id);
                    setDgMsg(t('carrierOnboarding.dgLicenceUploaded'));
                  })
                  .catch((err) => setFormError(getErrorDetail(err)));
              }}
            />
            {dgDocId ? (
              <div className="clox-form-actions mt-3">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    void openDocumentContent(dgDocId).catch((err) =>
                      setFormError(getErrorDetail(err)),
                    );
                  }}
                >
                  {t('compliance.viewDocument')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        <ChoiceCheck checked={oversize} onChange={(e) => setOversize(e.target.checked)}>
          {t('carrierOnboarding.capOversize')}
        </ChoiceCheck>
      </div>
      <div>
        <p className="mb-1 text-xs font-semibold text-clox-ink">
          {t('account.serviceRegions')}
        </p>
        <p className="mb-2 text-xs text-clox-mute">
          {t('account.serviceRegionsHint')}
        </p>
        <div className="flex flex-wrap gap-2">
          {AU_STATES.map((code) => {
            const on = serviceRegions.includes(code);
            const disabled = enabledRegionSet != null && !enabledRegionSet.has(code) && !on;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                title={disabled ? t('carrierOnboarding.regionNotActive') : undefined}
                className={
                  on
                    ? 'rounded-clox-md border border-clox-orange bg-clox-orange/10 px-3 py-1.5 text-xs font-semibold text-clox-orange shadow-sm transition'
                    : disabled
                      ? 'cursor-not-allowed rounded-clox-md border border-clox-border/50 bg-clox-surface-alt px-3 py-1.5 text-xs font-medium text-clox-faint opacity-50'
                      : 'rounded-clox-md border border-clox-border bg-clox-canvas px-3 py-1.5 text-xs font-medium text-clox-mute hover:border-clox-ink hover:text-clox-ink transition'
                }
                onClick={() => {
                  if (disabled) return;
                  setServiceRegions((prev) =>
                    prev.includes(code)
                      ? prev.length > 1
                        ? prev.filter((c) => c !== code)
                        : prev
                      : [...prev, code],
                  );
                }}
              >
                {code}
              </button>
            );
          })}
        </div>
      </div>
      {dgMsg ? <Notice tone="success">{dgMsg}</Notice> : null}
      {formError || mutation.isError ? (
        <Notice tone="error">{formError ?? getErrorDetail(mutation.error)}</Notice>
      ) : null}
      <div className="clox-form-actions">
        <Button type="submit" variant="cta" disabled={mutation.isPending || (dg && !dgDocId)}>
          {mutation.isPending ? t('saving') : t('saveAndContinue')}
        </Button>
      </div>
    </form>
  );
}

function pickLatestDoc(
  docs: Array<{ id: string; docType: string; status: string }>,
  docType: string,
) {
  const matches = docs.filter((d) => d.docType === docType);
  return (
    matches.find((d) => d.status === 'UPLOADED') ??
    matches.find((d) => d.status === 'UNDER_REVIEW') ??
    matches.find((d) => d.status === 'APPROVED') ??
    matches[0]
  );
}

function SubmitStep({
  data,
  onSubmitted,
}: {
  data: CarrierOnboarding;
  onSubmitted: () => Promise<CarrierOnboarding | void>;
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const toast = useToast();
  const isInfoRequested = data.company.status === 'INFO_REQUESTED';
  const existing = data.uploadedDocs ?? [];
  const pl = pickLatestDoc(
    existing.filter((d) => !d.vehicleId),
    'PUBLIC_LIABILITY',
  );
  const cargo = pickLatestDoc(
    existing.filter((d) => !d.vehicleId),
    'CARGO_INSURANCE',
  );
  const [plId, setPlId] = useState<string | null>(pl?.id ?? null);
  const [cargoId, setCargoId] = useState<string | null>(cargo?.id ?? null);
  const [showReplacePl, setShowReplacePl] = useState<boolean>(!pl?.id || isInfoRequested);
  const [showReplaceCargo, setShowReplaceCargo] = useState<boolean>(!cargo?.id || isInfoRequested);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);

  async function upload(docType: 'PUBLIC_LIABILITY' | 'CARGO_INSURANCE', file: File) {
    const uploaded = await uploadAndConfirmDocument({
      companyId: data.company.id,
      docType,
      file,
      filenameFallback: 'capture',
    });
    return uploaded.id;
  }

  async function viewDoc(docId: string) {
    setOpeningDocId(docId);
    try {
      await openDocumentContent(docId);
    } catch (err) {
      toast.error(getErrorDetail(err));
    } finally {
      setOpeningDocId(null);
    }
  }

  const submit = useMutation({
    mutationFn: () => {
      if (!plId || !cargoId) {
        throw new Error(t('carrierOnboarding.errorUploadPlCargo'));
      }
      return submitCarrierVerification([plId, cargoId]);
    },
    onSuccess: async () => {
      toast.success(t('carrierOnboarding.submitSuccess'));
      await onSubmitted();
    },
    onError: (err) => {
      toast.error(getErrorDetail(err));
    },
  });

  const missingDocs = !plId || !cargoId;

  return (
    <div className="mt-8 space-y-4">
      <h2 className="text-lg font-semibold">
        {isInfoRequested
          ? t('carrierOnboarding.resubmitTitle')
          : t('carrierOnboarding.submitTitle')}
      </h2>
      <p className="text-sm text-clox-mute">
        {isInfoRequested
          ? t('carrierOnboarding.resubmitHint')
          : t('carrierOnboarding.submitHint')}
      </p>

      <div className="space-y-3 rounded-xl border border-clox-border bg-clox-surface p-4 text-sm">
        <h3 className="font-semibold text-clox-ink">
          {t('carrierOnboarding.reviewChecklistTitle')}
        </h3>

        <div className="flex items-center justify-between gap-4 border-b border-clox-border pb-2">
          <div className="min-w-0">
            <p className="font-medium text-clox-ink">
              {data.company.legalName || t('carrierOnboarding.legalEntityFallback')}
            </p>
            <p className="text-xs text-clox-mute">
              {t('carrierOnboarding.abnStateLine', {
                abn: data.company.abn || t('dash'),
                state: data.company.homeRegionCode || 'VIC',
              })}
            </p>
          </div>
          <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-[var(--status-ok)]">
            {t('carrierOnboarding.statusComplete')}
          </span>
        </div>

        <div className="flex flex-col gap-3 border-b border-clox-border pb-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-clox-ink">{t('carrierOnboarding.publicLiability')}</span>
              {plId ? (
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-[var(--status-ok)]">
                  {t('carrierOnboarding.statusUploaded')}
                </span>
              ) : (
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-clox-warn">
                  {t('carrierOnboarding.statusMissing')}
                </span>
              )}
            </div>
            {pl?.status ? (
              <p className="text-xs text-clox-mute">
                {t('carrierOnboarding.docStatusLine', { status: pl.status })}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {plId ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={openingDocId === plId}
                onClick={() => void viewDoc(plId)}
              >
                {openingDocId === plId
                  ? t('compliance.openingDocument')
                  : t('documentsUpload.viewDocument')}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setShowReplacePl((prev) => !prev)}
            >
              {showReplacePl
                ? t('confirm.cancel')
                : t('carrierOnboarding.replaceDocument')}
            </Button>
          </div>
        </div>
        {showReplacePl ? (
          <FileInput
            className="mb-0"
            label={t('carrierOnboarding.publicLiability')}
            accept=".pdf,image/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                setUploadError(null);
                const id = await upload('PUBLIC_LIABILITY', f);
                setPlId(id);
                setShowReplacePl(false);
                toast.success(t('carrierOnboarding.plUploaded'));
              } catch (err) {
                const detail = getErrorDetail(err);
                setUploadError(detail);
                toast.error(detail);
              }
            }}
          />
        ) : null}

        <div className="flex flex-col gap-3 border-b border-clox-border pb-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-clox-ink">{t('carrierOnboarding.cargoInsurance')}</span>
              {cargoId ? (
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-[var(--status-ok)]">
                  {t('carrierOnboarding.statusUploaded')}
                </span>
              ) : (
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-clox-warn">
                  {t('carrierOnboarding.statusMissing')}
                </span>
              )}
            </div>
            {cargo?.status ? (
              <p className="text-xs text-clox-mute">
                {t('carrierOnboarding.docStatusLine', { status: cargo.status })}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {cargoId ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={openingDocId === cargoId}
                onClick={() => void viewDoc(cargoId)}
              >
                {openingDocId === cargoId
                  ? t('compliance.openingDocument')
                  : t('documentsUpload.viewDocument')}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setShowReplaceCargo((prev) => !prev)}
            >
              {showReplaceCargo
                ? t('confirm.cancel')
                : t('carrierOnboarding.replaceDocument')}
            </Button>
          </div>
        </div>
        {showReplaceCargo ? (
          <FileInput
            className="mb-0"
            label={t('carrierOnboarding.cargoInsurance')}
            accept=".pdf,image/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                setUploadError(null);
                const id = await upload('CARGO_INSURANCE', f);
                setCargoId(id);
                setShowReplaceCargo(false);
                toast.success(t('carrierOnboarding.cargoUploaded'));
              } catch (err) {
                const detail = getErrorDetail(err);
                setUploadError(detail);
                toast.error(detail);
              }
            }}
          />
        ) : null}

        <div className="flex items-center justify-between gap-4 border-b border-clox-border pb-2">
          <div className="min-w-0">
            <p className="font-medium text-clox-ink">{t('carrierOnboarding.stripePayoutsTitle')}</p>
            <p className="text-xs text-clox-mute">{t('carrierOnboarding.stripePayoutsHint')}</p>
          </div>
          <span
            className={cn(
              'shrink-0 whitespace-nowrap text-xs font-semibold',
              data.company.stripeConnectPayoutsEnabled
                ? 'text-[var(--status-ok)]'
                : 'text-[var(--status-warn)]',
            )}
          >
            {data.company.stripeConnectPayoutsEnabled
              ? t('carrierOnboarding.statusConnected')
              : t('carrierOnboarding.statusPending')}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 border-b border-clox-border pb-2">
          <div className="min-w-0">
            <p className="font-medium text-clox-ink">
              {t('carrierOnboarding.fleetCount', { count: data.vehicles.length })}
            </p>
            <p className="text-xs text-clox-mute">
              {data.vehicles.map((v) => v.registration || v.label).join(', ') ||
                t('carrierOnboarding.fleetNone')}
            </p>
          </div>
          <span
            className={cn(
              'shrink-0 whitespace-nowrap text-xs font-semibold',
              data.vehicles.length > 0 ? 'text-[var(--status-ok)]' : 'text-[var(--status-warn)]',
            )}
          >
            {data.vehicles.length > 0
              ? t('carrierOnboarding.fleetRwcsAttached')
              : t('carrierOnboarding.statusPending')}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 border-b border-clox-border pb-2">
          <div className="min-w-0">
            <p className="font-medium text-clox-ink">
              {t('carrierOnboarding.driversCount', { count: data.drivers.length })}
            </p>
            <p className="text-xs text-clox-mute">
              {data.drivers.map((d) => d.name || d.email).join(', ') ||
                t('carrierOnboarding.driversNone')}
            </p>
          </div>
          <span
            className={cn(
              'shrink-0 whitespace-nowrap text-xs font-semibold',
              data.drivers.length > 0 ? 'text-[var(--status-ok)]' : 'text-[var(--status-warn)]',
            )}
          >
            {data.drivers.length > 0
              ? t('carrierOnboarding.driversRegistered')
              : t('carrierOnboarding.statusPending')}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-medium text-clox-ink">{t('carrierOnboarding.coverageTitle')}</p>
            <p className="text-xs text-clox-mute">
              {t('carrierOnboarding.coverageRegions', {
                regions: data.company.serviceRegionCodes.join(', ') || 'VIC',
              })}
              {data.company.capabilities.length
                ? ` · ${data.company.capabilities
                    .map((cap) => {
                      switch (cap) {
                        case 'DG':
                          return t('carrierOnboarding.capDangerousGoods');
                        case 'REEFER':
                          return t('carrierOnboarding.capReefer');
                        case 'OVERSIZE':
                          return t('carrierOnboarding.capOversize');
                        case 'TAIL_LIFT':
                          return t('carrierOnboarding.capTailLift');
                        default:
                          return cap;
                      }
                    })
                    .join(', ')}`
                : ''}
            </p>
          </div>
          <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-[var(--status-ok)]">
            {t('carrierOnboarding.statusConfigured')}
          </span>
        </div>
      </div>

      {uploadError ? <Notice tone="error">{uploadError}</Notice> : null}
      {missingDocs ? (
        <Notice tone="warn">{t('carrierOnboarding.errorUploadPlCargo')}</Notice>
      ) : null}
      {submit.isError ? (
        <Notice tone="error">{getErrorDetail(submit.error)}</Notice>
      ) : null}

      <div className="clox-form-actions">
        <Button
          variant="cta"
          disabled={missingDocs || submit.isPending}
          onClick={() => {
            void (async () => {
              const ok = await confirm({
                title: t('confirm.submitComplianceTitle'),
                description: t('confirm.submitComplianceBody'),
                confirmLabel: isInfoRequested
                  ? t('carrierOnboarding.resubmitComplianceCase')
                  : t('carrierOnboarding.submitComplianceCase'),
              });
              if (ok) submit.mutate();
            })();
          }}
        >
          {submit.isPending
            ? t('submitting')
            : isInfoRequested
              ? t('carrierOnboarding.resubmitComplianceCase')
              : t('carrierOnboarding.submitComplianceCase')}
        </Button>
      </div>
    </div>
  );
}
