import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import { Button, Field, Notice, Select, StatusPill, useConfirm, useToast } from '@/components/ui';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import {
  EWD_SCHEDULE_A_DECLARATION,
  createManualEwdRecord,
  generateEwdRoadsidePin,
  getErrorDetail,
  getEwdStatus,
  getEwdTodaySheet,
  listEwdDailySheets,
  listEwdMalfunctions,
  listEwdRecords,
  reportEwdMalfunction,
  resolveEwdMalfunction,
  signEwdDailySheet,
  switchEwdActivity,
  updateEwdScheme,
  verifyEwdChain,
  type EwdActivityType,
  type EwdChainVerifyResult,
  type EwdFatigueScheme,
} from '@/lib/api';
import { formatEnumLabel } from '@/lib/status-tone';
import {
  enqueueOfflineMutation,
  flushOfflineMutationQueue,
  isOfflineNetworkError,
  listQueuedOfflineMutations,
  withOfflineReadCache,
} from '@/lib/offline-trip-store';
import { useOnlineStatus } from '@/lib/use-wake-lock';

const FATIGUE_SCHEME_OPTIONS: Array<{ value: EwdFatigueScheme; label: string }> = [
  { value: 'STANDARD_SOLO', label: 'Standard Hours (Solo)' },
  { value: 'STANDARD_TWO_UP', label: 'Standard Hours (Two-Up)' },
  { value: 'BFM_SOLO', label: 'Basic Fatigue Management (BFM Solo)' },
  { value: 'AFM', label: 'Advanced Fatigue Management (AFM)' },
];

function formatWhen(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-AU');
  } catch {
    return iso;
  }
}

function dateIsoFromSheetDate(value: string): string {
  // Prisma Date may arrive as ISO datetime; sign API wants YYYY-MM-DD.
  return value.slice(0, 10);
}

function formatHoursMins(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  const clamped = Math.max(0, Math.round(minutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function DriverEwdPage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const isDriver = role === AppRole.DRIVER;
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [signature, setSignature] = useState('');
  const [editActivity, setEditActivity] = useState<EwdActivityType>('WORK');
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editReason, setEditReason] = useState('');
  const [pinDisplay, setPinDisplay] = useState<{ pin: string; expiresAt: string } | null>(null);
  const [selectedScheme, setSelectedScheme] = useState<EwdFatigueScheme>('STANDARD_SOLO');
  const [coDriverName, setCoDriverName] = useState('');
  const [coDriverLicence, setCoDriverLicence] = useState('');
  const [malfunctionReason, setMalfunctionReason] = useState('');
  const [malfunctionWwdRef, setMalfunctionWwdRef] = useState('');
  const [chainResult, setChainResult] = useState<EwdChainVerifyResult | null>(null);
  const isOnline = useOnlineStatus();
  const [ewdOfflineQueued, setEwdOfflineQueued] = useState(0);

  const statusQuery = useQuery({
    queryKey: ['driver', 'ewd', 'status'],
    queryFn: () => withOfflineReadCache('ewd:status', getEwdStatus),
    refetchInterval: isOnline ? 60_000 : false,
    enabled: isDriver,
  });

  const recordsQuery = useQuery({
    queryKey: ['driver', 'ewd', 'records', 14],
    queryFn: () => withOfflineReadCache('ewd:records:14', () => listEwdRecords(14)),
    enabled: isDriver,
  });

  const sheetQuery = useQuery({
    queryKey: ['driver', 'ewd', 'sheet', 'today'],
    queryFn: () => withOfflineReadCache('ewd:sheet:today', getEwdTodaySheet),
    enabled: isDriver,
  });

  const sheets28Query = useQuery({
    queryKey: ['driver', 'ewd', 'sheets', 28],
    queryFn: () => withOfflineReadCache('ewd:sheets:28', () => listEwdDailySheets(28)),
    enabled: isDriver,
  });

  const malfunctionsQuery = useQuery({
    queryKey: ['driver', 'ewd', 'malfunctions'],
    queryFn: () => withOfflineReadCache('ewd:malfunctions', listEwdMalfunctions),
    enabled: isDriver,
  });

  useEffect(() => {
    const syncEwd = async () => {
      const queued = await listQueuedOfflineMutations({ kinds: ['EWD_SWITCH'] });
      setEwdOfflineQueued(queued.length);
      if (!isOnline || queued.length === 0) return;
      const { flushed, remaining } = await flushOfflineMutationQueue(
        async (item) => {
          await switchEwdActivity({
            activity: item.payload.activity as EwdActivityType,
            workType: item.payload.workType as 'DRIVING' | 'OTHER' | undefined,
          });
        },
        { kinds: ['EWD_SWITCH'] },
      );
      setEwdOfflineQueued(remaining);
      if (flushed > 0) {
        await qc.invalidateQueries({ queryKey: ['driver', 'ewd'] });
        toast.success(
          t('driverEwd.offlineSynced', {
            defaultValue: 'Synced {{count}} offline work/rest update(s).',
            count: flushed,
          }),
        );
      }
    };
    void syncEwd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  useEffect(() => {
    if (statusQuery.data?.fatigueScheme) {
      setSelectedScheme(statusQuery.data.fatigueScheme);
    }
  }, [statusQuery.data?.fatigueScheme]);

  const switchMut = useMutation({
    mutationFn: async (vars: { activity: EwdActivityType; workType?: 'DRIVING' | 'OTHER' }) => {
      const payload = {
        activity: vars.activity,
        workType: vars.activity === 'WORK' ? (vars.workType ?? 'DRIVING') : undefined,
      };
      try {
        return await switchEwdActivity(payload);
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueOfflineMutation({ kind: 'EWD_SWITCH', payload });
          const queued = await listQueuedOfflineMutations({ kinds: ['EWD_SWITCH'] });
          setEwdOfflineQueued(queued.length);
          return { offlineQueued: true as const };
        }
        throw err;
      }
    },
    onSuccess: async (res) => {
      if (res && typeof res === 'object' && 'offlineQueued' in res) {
        toast.info(
          t('driverEwd.queuedOffline', {
            defaultValue: 'Activity saved offline — will sync automatically when signal returns.',
          }),
        );
        return;
      }
      toast.success(t('driverEwd.switched', { defaultValue: 'Activity updated' }));
      await qc.invalidateQueries({ queryKey: ['driver', 'ewd'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const signMut = useMutation({
    mutationFn: () => {
      // Never fall back to UTC date (QA-UX-07): AU drivers signing at 09:00 AEDT would sign yesterday's sheet.
      const auToday = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Australia/Melbourne',
      }).format(new Date());
      const date = sheetQuery.data?.date
        ? dateIsoFromSheetDate(String(sheetQuery.data.date))
        : auToday;
      return signEwdDailySheet({ date, signature: signature.trim() });
    },
    onSuccess: async () => {
      toast.success(t('driverEwd.signed', { defaultValue: 'Daily sheet signed' }));
      setSignature('');
      await qc.invalidateQueries({ queryKey: ['driver', 'ewd'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const manualMut = useMutation({
    mutationFn: async () => {
      const start = new Date(editStart);
      const end = new Date(editEnd);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        throw new Error(
          t('driverEwd.invalidDates', { defaultValue: 'Enter valid start and end times.' }),
        );
      }
      if (end.getTime() <= start.getTime()) {
        throw new Error(
          t('driverEwd.endBeforeStart', { defaultValue: 'End time must be after start time.' }),
        );
      }
      return createManualEwdRecord({
        activity: editActivity,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        editReason: editReason.trim(),
      });
    },
    onSuccess: async () => {
      toast.success(t('driverEwd.manualSaved', { defaultValue: 'Correction saved' }));
      setEditReason('');
      await qc.invalidateQueries({ queryKey: ['driver', 'ewd'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const pinMut = useMutation({
    mutationFn: generateEwdRoadsidePin,
    onSuccess: (row) => {
      setPinDisplay({ pin: row.accessPin, expiresAt: row.expiresAt });
      toast.success(t('driverEwd.pinReady', { defaultValue: 'Roadside PIN ready' }));
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const schemeMut = useMutation({
    mutationFn: () =>
      updateEwdScheme({
        fatigueScheme: selectedScheme,
        ...(selectedScheme === 'STANDARD_TWO_UP' && coDriverName.trim()
          ? { coDriverName: coDriverName.trim() }
          : {}),
        ...(selectedScheme === 'STANDARD_TWO_UP' && coDriverLicence.trim()
          ? { coDriverLicence: coDriverLicence.trim() }
          : {}),
      }),
    onSuccess: async () => {
      toast.success(t('driverEwd.schemeUpdated', { defaultValue: 'Fatigue scheme updated' }));
      await qc.invalidateQueries({ queryKey: ['driver', 'ewd'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const verifyChainMut = useMutation({
    mutationFn: verifyEwdChain,
    onSuccess: (res) => {
      setChainResult(res);
      if (res.valid) {
        toast.success(t('driverEwd.chainValid', { defaultValue: 'SHA-256 hash chain verified' }));
      } else {
        toast.error(t('driverEwd.chainBroken', { defaultValue: 'Hash chain mismatch detected' }));
      }
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const reportMalfunctionMut = useMutation({
    mutationFn: () =>
      reportEwdMalfunction({
        reason: malfunctionReason.trim(),
        ...(malfunctionWwdRef.trim() ? { wwdRef: malfunctionWwdRef.trim() } : {}),
      }),
    onSuccess: async () => {
      setMalfunctionReason('');
      setMalfunctionWwdRef('');
      toast.success(
        t('driverEwd.malfunctionLogged', {
          defaultValue: 'Malfunction logged — switch to Written Work Diary until resolved',
        }),
      );
      await qc.invalidateQueries({ queryKey: ['driver', 'ewd'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const resolveMalfunctionMut = useMutation({
    mutationFn: (id: string) =>
      resolveEwdMalfunction(
        id,
        malfunctionWwdRef.trim() ? { wwdRef: malfunctionWwdRef.trim() } : {},
      ),
    onSuccess: async () => {
      setMalfunctionWwdRef('');
      toast.success(t('driverEwd.malfunctionResolved', { defaultValue: 'EWD malfunction resolved' }));
      await qc.invalidateQueries({ queryKey: ['driver', 'ewd'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const activeMalfunction =
    statusQuery.data?.activeMalfunction ??
    (malfunctionsQuery.data ?? []).find(
      (m) =>
        (m.status ? m.status === 'ACTIVE' : true) &&
        !m.endedAt &&
        !m.resolvedAt,
    ) ??
    null;

  const sheetDateLabel = useMemo(() => {
    if (!sheetQuery.data?.date) return '—';
    return dateIsoFromSheetDate(String(sheetQuery.data.date));
  }, [sheetQuery.data?.date]);

  const currentActivity = statusQuery.data?.currentActivity ?? null;
  const fatigueStatus = statusQuery.data ?? null;

  if (!isDriver) return <Navigate to="/" replace />;

  async function onSwitch(activity: EwdActivityType, workType?: 'DRIVING' | 'OTHER') {
    const label =
      activity === 'REST'
        ? t('driverEwd.startRest', { defaultValue: 'Start REST' })
        : workType === 'OTHER'
          ? t('driverEwd.startOtherWork', { defaultValue: 'Start Non-Driving Work' })
          : t('driverEwd.startDriving', { defaultValue: 'Start Driving (WORK)' });
    const ok = await confirm({
      title: `${label}?`,
      description: t('driverEwd.confirmSwitchBody', {
        defaultValue: 'Closes the current interval and opens a new one in your work diary.',
      }),
      confirmLabel: activity === 'REST' ? 'REST' : workType === 'OTHER' ? 'WORK (Other)' : 'WORK (Driving)',
    });
    if (ok) switchMut.mutate({ activity, workType });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-semibold text-clox-ink">
            {t('driverEwd.titleLive', { defaultValue: 'Work & Rest Diary' })}
          </h1>
          <p className="mt-1 text-sm text-clox-mute">
            {t('driverEwd.subtitleLive', {
              defaultValue:
                'Heavy vehicle work & rest log with daily sign-off and compliance summary PIN.',
            })}
          </p>
        </div>
        {currentActivity ? (
          <StatusPill tone={currentActivity === 'WORK' ? 'warn' : 'ok'}>
            {currentActivity === 'WORK'
              ? t('driverEwd.currentWork', { defaultValue: 'Active: WORK' })
              : t('driverEwd.currentRest', { defaultValue: 'Active: REST' })}
          </StatusPill>
        ) : null}
      </div>

      {!isOnline || ewdOfflineQueued > 0 ? (
        <Notice tone="warn" className="text-xs">
          {!isOnline
            ? t('driverEwd.offlineCachedNotice', {
                defaultValue:
                  'Offline mode — showing cached 28-day work & rest diary. WORK/REST switches ({{count}} queued) will sync automatically when signal returns.',
                count: ewdOfflineQueued,
              })
            : t('driverEwd.offlinePendingSync', {
                defaultValue: '{{count}} offline work/rest update(s) syncing...',
                count: ewdOfflineQueued,
              })}
        </Notice>
      ) : null}

      <Notice tone="info" className="text-xs">
        {t('driverEwd.internalLogDisclaimer', {
          defaultValue:
            'For internal work & rest tracking only. Drivers must continue to maintain an official written or approved work diary where required by law.',
        })}
      </Notice>

      {fatigueStatus ? (
        <section className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-clox-ink">
              {t('driverEwd.fatigueSummaryTitle', { defaultValue: 'Live Fatigue & Hours Summary' })}
            </h2>
            <span className="text-xs font-medium text-clox-mute">
              {FATIGUE_SCHEME_OPTIONS.find((o) => o.value === fatigueStatus.fatigueScheme)?.label ??
                'Standard Hours (Solo)'}
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt p-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-clox-mute">
                {t('driverEwd.untilBreakLabel', { defaultValue: 'Next mandatory rest' })}
              </p>
              <p
                className={`mt-1 font-display text-xl font-bold ${
                  fatigueStatus.minutesUntilBreakRequired <= 30
                    ? 'text-clox-danger'
                    : fatigueStatus.minutesUntilBreakRequired <= 60
                      ? 'text-amber-700'
                      : 'text-clox-ink'
                }`}
              >
                {fatigueStatus.minutesUntilBreakRequired <= 0
                  ? t('driverEwd.restDueNow', { defaultValue: 'Rest due now' })
                  : formatHoursMins(fatigueStatus.minutesUntilBreakRequired)}
              </p>
              {fatigueStatus.breakRequiredAt ? (
                <p className="mt-0.5 text-[11px] text-clox-mute">
                  By {formatWhen(fatigueStatus.breakRequiredAt)}
                </p>
              ) : null}
            </div>
            <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt p-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-clox-mute">
                {t('driverEwd.work24hLabel', { defaultValue: 'Work (last 24h)' })}
              </p>
              <p className="mt-1 font-display text-xl font-bold text-clox-ink">
                {formatHoursMins(fatigueStatus.workMinutesLast24h)}
              </p>
              <p className="mt-0.5 text-[11px] text-clox-mute">
                Rest: {formatHoursMins(fatigueStatus.restMinutesLast24h)}
              </p>
            </div>
            <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt p-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-clox-mute">
                {t('driverEwd.continuousRestLabel', { defaultValue: 'Continuous rest (24h)' })}
              </p>
              <p className="mt-1 font-display text-xl font-bold text-clox-ink">
                {formatHoursMins(fatigueStatus.continuousRestMinutesLast24h)}
              </p>
              <p className="mt-0.5 text-[11px] text-clox-mute">
                Min required: {formatHoursMins(fatigueStatus.minRestMinutes)}
              </p>
            </div>
            <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt p-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-clox-mute">
                {t('driverEwd.work7d14dLabel', { defaultValue: '7d / 14d work' })}
              </p>
              <p className="mt-1 font-display text-xl font-bold text-clox-ink">
                {fatigueStatus.workMinutesLast7d != null
                  ? formatHoursMins(fatigueStatus.workMinutesLast7d)
                  : '—'}
                {fatigueStatus.workMinutesLast14d != null
                  ? ` / ${formatHoursMins(fatigueStatus.workMinutesLast14d)}`
                  : ''}
              </p>
              <p className="mt-0.5 text-[11px] text-clox-mute">
                Current: {formatHoursMins(fatigueStatus.currentDurationMinutes)}
              </p>
            </div>
          </div>
          {fatigueStatus.potentialBreaches && fatigueStatus.potentialBreaches.length > 0 ? (
            <Notice tone="error" title={t('driverEwd.breachAlertTitle', { defaultValue: 'Fatigue limit alert' })}>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
                {fatigueStatus.potentialBreaches.map((b, idx) => (
                  <li key={`${b.ruleName}-${idx}`}>
                    <strong>{b.severity}</strong> — {b.description} (actual {formatHoursMins(b.actualMinutes)} vs limit{' '}
                    {formatHoursMins(b.allowableMinutes)})
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
        </section>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-3">
        <Button
          type="button"
          size="block"
          variant={currentActivity === 'WORK' ? 'primary' : 'cta'}
          disabled={switchMut.isPending}
          onClick={() => void onSwitch('WORK', 'DRIVING')}
        >
          {t('driverEwd.startDriving', { defaultValue: 'Driving (WORK)' })}
        </Button>
        <Button
          type="button"
          size="block"
          variant="secondary"
          disabled={switchMut.isPending}
          onClick={() => void onSwitch('WORK', 'OTHER')}
        >
          {t('driverEwd.startOtherWork', { defaultValue: 'Dock / Load (WORK)' })}
        </Button>
        <Button
          type="button"
          size="block"
          variant="secondary"
          disabled={switchMut.isPending || currentActivity === 'REST'}
          onClick={() => void onSwitch('REST')}
        >
          {currentActivity === 'REST'
            ? t('driverEwd.onRestNow', { defaultValue: 'Currently on REST' })
            : t('driverEwd.startRest', { defaultValue: 'Start REST' })}
        </Button>
      </div>

      <section className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">
            {t('driverEwd.todaySheet', { defaultValue: 'Today’s sheet' })}
          </h2>
          {sheetQuery.data ? (
            <StatusPill tone={sheetQuery.data.status === 'SUBMITTED' ? 'ok' : 'warn'}>
              {formatEnumLabel(sheetQuery.data.status)}
            </StatusPill>
          ) : null}
        </div>
        {sheetQuery.isLoading ? <LoadingBlock /> : null}
        {sheetQuery.isError ? (
          <Notice tone="error">{getErrorDetail(sheetQuery.error)}</Notice>
        ) : null}
        {sheetQuery.data ? (
          <p className="text-sm text-clox-mute">
            {sheetDateLabel} · {sheetQuery.data.timezone} · work{' '}
            {sheetQuery.data.totalWorkMinutes}m · rest {sheetQuery.data.totalRestMinutes}m
          </p>
        ) : null}
        <Notice tone="info">
          <p className="text-xs leading-relaxed">{EWD_SCHEDULE_A_DECLARATION}</p>
        </Notice>
        <Field
          label={t('driverEwd.signature', { defaultValue: 'Type full name to sign' })}
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
          disabled={sheetQuery.data?.status === 'SUBMITTED'}
        />
        <Button
          type="button"
          disabled={
            signMut.isPending ||
            signature.trim().length < 5 ||
            sheetQuery.data?.status === 'SUBMITTED'
          }
          onClick={() => signMut.mutate()}
        >
          {t('driverEwd.signSheet', { defaultValue: 'Sign daily sheet' })}
        </Button>
      </section>

      <section className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
        <h2 className="font-display text-lg font-semibold">
          {t('driverEwd.roadside', { defaultValue: 'Roadside inspection & record integrity' })}
        </h2>
        <p className="text-sm text-clox-mute">
          {t('driverEwd.roadsideHint', {
            defaultValue: 'Generate a temporary PIN for an inspector (valid ~30 minutes) or verify the tamper-evident SHA-256 chain.',
          })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={pinMut.isPending}
            onClick={() => pinMut.mutate()}
          >
            {t('driverEwd.generatePin', { defaultValue: 'Generate PIN' })}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={verifyChainMut.isPending}
            onClick={() => verifyChainMut.mutate()}
          >
            {verifyChainMut.isPending
              ? t('driverEwd.verifyingChain', { defaultValue: 'Verifying…' })
              : t('driverEwd.verifyChain', { defaultValue: 'Verify SHA-256 chain' })}
          </Button>
        </div>
        {chainResult ? (
          <Notice tone={chainResult.valid ? 'success' : 'error'}>
            {chainResult.valid
              ? t('driverEwd.chainOkMsg', {
                  defaultValue: 'Tamper-evident SHA-256 record chain verified intact ({{count}} records checked).',
                  count:
                    chainResult.checkedCount ??
                    chainResult.checkedRecords ??
                    chainResult.totalRecords ??
                    0,
                })
              : chainResult.message ||
                t('driverEwd.chainFailMsg', {
                  defaultValue: 'Hash chain verification detected a mismatch. Contact your transport operator.',
                })}
          </Notice>
        ) : null}
        {pinDisplay ? (
          <div className="rounded-clox-sm bg-clox-surface-alt px-3 py-3 text-center">
            <p className="font-mono text-3xl font-semibold tracking-widest">{pinDisplay.pin}</p>
            <p className="mt-1 text-xs text-clox-mute">
              {t('driverEwd.pinExpires', {
                defaultValue: 'Expires {{when}}',
                when: formatWhen(pinDisplay.expiresAt),
              })}
            </p>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
        <h2 className="font-display text-lg font-semibold">
          {t('driverEwd.history', { defaultValue: 'Recent intervals' })}
        </h2>
        {recordsQuery.isLoading ? <LoadingBlock /> : null}
        {recordsQuery.isError ? (
          <Notice tone="error">{getErrorDetail(recordsQuery.error)}</Notice>
        ) : null}
        {!recordsQuery.isLoading && (recordsQuery.data?.length ?? 0) === 0 ? (
          <EmptyBlock
            title={t('driverEwd.emptyHistory', { defaultValue: 'No diary records yet' })}
            description={t('driverEwd.emptyHistoryHint', {
              defaultValue: 'Start WORK or REST, or begin an active trip.',
            })}
          />
        ) : null}
        <ul className="divide-y divide-clox-border/60">
          {(recordsQuery.data ?? []).map((row) => (
            <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
              <div>
                <p className="font-medium">
                  {row.activity}
                  {row.isEdited ? (
                    <span className="ml-2 text-xs text-amber-700">
                      {t('driverEwd.editedBadge', { defaultValue: 'edited' })}
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-clox-mute">
                  {formatWhen(row.startTime)} → {formatWhen(row.endTime)}
                  {row.durationMinutes != null ? ` · ${row.durationMinutes}m` : ''}
                </p>
                {row.editReason ? (
                  <p className="text-xs text-clox-mute">{row.editReason}</p>
                ) : null}
              </div>
              {row.vehicleRego ? (
                <span className="font-mono text-xs text-clox-mute">{row.vehicleRego}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
        <h2 className="font-display text-lg font-semibold">
          {t('driverEwd.correction', { defaultValue: 'Manual correction' })}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block text-clox-mute">
              {t('driverEwd.activityLabel', { defaultValue: 'Activity' })}
            </span>
            <select
              className="w-full rounded-clox-sm border border-clox-border bg-clox-surface px-3 py-2"
              value={editActivity}
              onChange={(e) => setEditActivity(e.target.value as EwdActivityType)}
            >
              <option value="WORK">{t('driverEwd.work', { defaultValue: 'Work' })}</option>
              <option value="REST">{t('driverEwd.rest', { defaultValue: 'Rest' })}</option>
            </select>
          </label>
          <Field
            label={t('driverEwd.reasonRequired', { defaultValue: 'Reason (required)' })}
            value={editReason}
            onChange={(e) => setEditReason(e.target.value)}
          />
          <Field
            label={t('driverEwd.startLocal', { defaultValue: 'Start (local)' })}
            type="datetime-local"
            value={editStart}
            onChange={(e) => setEditStart(e.target.value)}
          />
          <Field
            label={t('driverEwd.endLocal', { defaultValue: 'End (local)' })}
            type="datetime-local"
            value={editEnd}
            onChange={(e) => setEditEnd(e.target.value)}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={
            manualMut.isPending ||
            editReason.trim().length < 5 ||
            !editStart ||
            !editEnd
          }
          onClick={() => manualMut.mutate()}
        >
          {t('driverEwd.saveCorrection', { defaultValue: 'Save correction' })}
        </Button>
      </section>

      <section className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
        <h2 className="font-display text-lg font-semibold">
          {t('driverEwd.schemeTitle', { defaultValue: 'Active fatigue hours scheme' })}
        </h2>
        <p className="text-xs text-clox-mute">
          {t('driverEwd.schemeHint', {
            defaultValue: 'Select your accredited work/rest hours scheme under the HVNL.',
          })}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label={t('driverEwd.schemeLabel', { defaultValue: 'Fatigue scheme' })}
            value={selectedScheme}
            onChange={(e) => setSelectedScheme(e.target.value as EwdFatigueScheme)}
          >
            {FATIGUE_SCHEME_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
          {selectedScheme === 'STANDARD_TWO_UP' ? (
            <>
              <Field
                label={t('driverEwd.coDriverName', { defaultValue: 'Two-Up co-driver name' })}
                value={coDriverName}
                onChange={(e) => setCoDriverName(e.target.value)}
              />
              <Field
                label={t('driverEwd.coDriverLicence', { defaultValue: 'Co-driver licence number' })}
                value={coDriverLicence}
                onChange={(e) => setCoDriverLicence(e.target.value)}
              />
            </>
          ) : null}
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={schemeMut.isPending}
          onClick={() => schemeMut.mutate()}
        >
          {schemeMut.isPending
            ? t('saving', { defaultValue: 'Saving…' })
            : t('driverEwd.saveScheme', { defaultValue: 'Update fatigue scheme' })}
        </Button>
      </section>

      <section className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">
            {t('driverEwd.sheets28Title', { defaultValue: '28-day daily sheets (HVNL)' })}
          </h2>
          <span className="text-xs text-clox-mute">
            {(sheets28Query.data ?? []).length} sheet(s)
          </span>
        </div>
        {sheets28Query.isLoading ? <LoadingBlock /> : null}
        {sheets28Query.isError ? (
          <Notice tone="error">{getErrorDetail(sheets28Query.error)}</Notice>
        ) : null}
        {!sheets28Query.isLoading && (sheets28Query.data?.length ?? 0) === 0 ? (
          <p className="text-sm text-clox-mute">
            {t('driverEwd.noSheets28', { defaultValue: 'No 28-day daily sheets recorded yet.' })}
          </p>
        ) : (
          <ul className="divide-y divide-clox-border/60">
            {(sheets28Query.data ?? []).map((sheet) => (
              <li
                key={sheet.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <div>
                  <p className="font-mono text-xs font-semibold text-clox-ink">
                    {dateIsoFromSheetDate(String(sheet.date))}
                  </p>
                  <p className="text-xs text-clox-mute">
                    Work {sheet.totalWorkMinutes}m · Rest {sheet.totalRestMinutes}m
                  </p>
                </div>
                <StatusPill
                  tone={
                    sheet.status === 'VERIFIED' || sheet.status === 'SUBMITTED' ? 'ok' : 'info'
                  }
                >
                  {formatEnumLabel(sheet.status)}
                </StatusPill>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-4">
        <h2 className="font-display text-lg font-semibold">
          {t('driverEwd.malfunctionTitle', {
            defaultValue: 'EWD malfunction & Written Work Diary fallback',
          })}
        </h2>
        {activeMalfunction ? (
          <div className="space-y-3">
            <Notice tone="warn">
              <strong>
                {t('driverEwd.activeMalfunctionLabel', { defaultValue: 'Active EWD malfunction:' })}
              </strong>{' '}
              {activeMalfunction.reason} (
              {t('driverEwd.startedAt', {
                when: formatWhen(activeMalfunction.startedAt),
                defaultValue: 'started {{when}}',
              })}
              {activeMalfunction.wwdRef ? ` · WWD Ref: ${activeMalfunction.wwdRef}` : ''}).{' '}
              {t('driverEwd.wwdFallbackNotice', {
                defaultValue: 'Continue recording hours in your Written Work Diary until resolved.',
              })}
            </Notice>
            <Field
              label={t('driverEwd.wwdRefOptional', {
                defaultValue: 'Written Work Diary page/ref (optional)',
              })}
              value={malfunctionWwdRef}
              onChange={(e) => setMalfunctionWwdRef(e.target.value)}
            />
            <Button
              type="button"
              variant="primary"
              disabled={resolveMalfunctionMut.isPending}
              onClick={() => resolveMalfunctionMut.mutate(activeMalfunction.id)}
            >
              {resolveMalfunctionMut.isPending
                ? t('saving', { defaultValue: 'Saving…' })
                : t('driverEwd.resolveMalfunction', { defaultValue: 'Mark malfunction resolved' })}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-clox-mute">
              {t('driverEwd.malfunctionHint', {
                defaultValue:
                  'If your device or EWD malfunctions, log it immediately and switch to a Written Work Diary (WWD) under HVNL s341.',
              })}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={t('driverEwd.malfunctionReason', {
                  defaultValue: 'Malfunction reason (min 5 chars)',
                })}
                value={malfunctionReason}
                onChange={(e) => setMalfunctionReason(e.target.value)}
                placeholder="e.g. Device power failure / screen unresponsive"
              />
              <Field
                label={t('driverEwd.wwdRefOptional', {
                  defaultValue: 'Written Work Diary ref (optional)',
                })}
                value={malfunctionWwdRef}
                onChange={(e) => setMalfunctionWwdRef(e.target.value)}
                placeholder="e.g. WWD-2026-042"
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={reportMalfunctionMut.isPending || malfunctionReason.trim().length < 5}
              onClick={() => reportMalfunctionMut.mutate()}
            >
              {reportMalfunctionMut.isPending
                ? t('saving', { defaultValue: 'Saving…' })
                : t('driverEwd.reportMalfunction', {
                    defaultValue: 'Report malfunction & switch to WWD',
                  })}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
