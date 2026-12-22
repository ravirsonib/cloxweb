import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import {
  createAdminFuelIndex,
  createAdminRateFloorDraft,
  createAdminRateFloorOverride,
  deleteAdminPublicHoliday,
  expireAdminRateFloorOverride,
  exportAdminRateFloorChecksCsv,
  getAdminFuelIndexStatus,
  getAdminRateFloorVersion,
  getErrorDetail,
  isAxiosError,
  listAdminFuelIndexes,
  listAdminPublicHolidays,
  listAdminRateFloorChecks,
  listAdminRateFloorOverrides,
  listAdminRateFloorVersions,
  patchAdminRateFloorBody,
  patchAdminRateFloorLine,
  publishAdminRateFloorVersion,
  submitAdminRateFloorApproval,
  upsertAdminPublicHoliday,
  withdrawAdminRateFloorApproval,
  type FuelIndexDto,
  type RateFloorBodyLoadingDto,
  type RateFloorLineDto,
} from '@/lib/api';
import {
  Button,
  DataTable,
  Field,
  Notice,
  StatusPill,
  useConfirm,
  useTableSort,
  useToast,
} from '@/components/ui';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import { AdminRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

function centsToDollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

function dollarsToCents(value: string): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function dollarsToCentsAllowZero(value: string): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function fuelConfirmRequired(err: unknown): boolean {
  if (!isAxiosError(err)) return false;
  const data = err.response?.data as
    | { code?: string; message?: string | { code?: string } }
    | undefined;
  if (data?.code === 'FUEL_MOVE_CONFIRM_REQUIRED') return true;
  if (data?.message && typeof data.message === 'object') {
    return data.message.code === 'FUEL_MOVE_CONFIRM_REQUIRED';
  }
  return false;
}

function holidayDateIso(value: string): string {
  return value.slice(0, 10);
}

const AU_HOLIDAY_STATES = ['NATIONAL', 'NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'] as const;

const VEHICLE_CLASS_ORDER: Record<string, number> = {
  MOTORBIKE: 1,
  CAR: 2,
  UTE: 3,
  VAN_SWB: 4,
  VAN_MWB: 5,
  VAN: 6,
  RIGID_1_2T: 7,
  RIGID_3_4T: 8,
  RIGID_4_6T: 9,
  RIGID_8_10T: 10,
  RIGID_12_14: 11,
  FLATBED: 12,
  REEFER: 13,
  CRANE: 14,
  CONTAINER: 15,
  SEMI: 16,
  BDOUBLE: 17,
  ROAD_TRAIN: 18,
};

const VEHICLE_CLASS_LABELS: Record<string, string> = {
  MOTORBIKE: 'Motorbike / Scooter',
  CAR: 'Car / Courier',
  UTE: 'Ute (1t)',
  VAN_SWB: 'Van (SWB)',
  VAN_MWB: 'Van (MWB)',
  VAN: 'Van (LWB / Hi-Roof)',
  RIGID_1_2T: 'Rigid 1–2t',
  RIGID_3_4T: 'Rigid 3–4t',
  RIGID_4_6T: 'Rigid 4–6t',
  RIGID_8_10T: 'Rigid 8–10t',
  RIGID_12_14: 'Rigid 12–14t',
  FLATBED: 'Flatbed / Tray',
  REEFER: 'Refrigerated Truck',
  CRANE: 'Crane Truck (Hiab)',
  CONTAINER: 'Container / Sideloader',
  SEMI: 'Semi-Trailer',
  BDOUBLE: 'B-Double',
  ROAD_TRAIN: 'Road Train',
};

const BODY_LABELS: Record<string, string> = {
  DRY: 'Dry / General',
  TAILLIFT: 'Tail-lift',
  TIPPER: 'Tipper',
  TANKER: 'Tanker',
  LIVESTOCK: 'Livestock',
  DG: 'Dangerous Goods (DG)',
  REEFER: 'Refrigerated (Reefer)',
  CRANE: 'Crane / Hiab',
  MEZZANINE: 'Mezzanine Floor (Mezz Decks)',
};

const LABOUR_PERIOD_LABELS: Record<string, string> = {
  WEEKDAY_ORDINARY: 'Weekday',
  AFTERNOON: 'Afternoon',
  NIGHT: 'Night',
  SATURDAY: 'Saturday',
  SUNDAY: 'Sunday',
  PUBLIC_HOLIDAY: 'Public Holiday',
};

const BASIS_DESCRIPTIONS: Record<string, string> = {
  V: 'VIC schedule anchor adjusted',
  W: 'WA guideline interpolation',
  D: 'Derived — validate with operators',
};

type TranslateFn = (key: string, opts?: Record<string, unknown>) => string;

function formatVehicleClassLabel(code: string, t: TranslateFn): string {
  const defaultLabel = VEHICLE_CLASS_LABELS[code];
  return defaultLabel
    ? t(`adminRateFloor.vehicleClass.${code}`, { defaultValue: defaultLabel })
    : code.replace(/_/g, ' ');
}

function formatBodyLabel(code: string, t: TranslateFn): string {
  const defaultLabel = BODY_LABELS[code];
  return defaultLabel
    ? t(`adminRateFloor.body.${code}`, { defaultValue: defaultLabel })
    : code.replace(/_/g, ' ');
}

function formatLabourPeriodLabel(code: string, t: TranslateFn): string {
  const defaultLabel = LABOUR_PERIOD_LABELS[code];
  return defaultLabel
    ? t(`adminRateFloor.labourPeriod.${code}`, { defaultValue: defaultLabel })
    : code.replace(/_/g, ' ');
}

function formatBasisDescription(code: string, t: TranslateFn): string {
  const defaultDesc = BASIS_DESCRIPTIONS[code];
  return defaultDesc
    ? t(`adminRateFloor.basisDesc.${code}`, { defaultValue: defaultDesc })
    : code;
}

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function FuelHistoryChart({ rows }: { rows: FuelIndexDto[] }) {
  const { t } = useTranslation('common');
  const points = [...rows].reverse();
  if (points.length < 2) {
    return (
      <p className="text-xs text-clox-muted">
        {t('adminRateFloor.fuelHistoryNeedTwo', {
          defaultValue: 'Need at least two fuel weeks to chart history.',
        })}
      </p>
    );
  }
  const values = points.map((p) => p.dieselCpl);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const w = 480;
  const h = 120;
  const pad = 8;
  const coords = points
    .map((p, i) => {
      const x = pad + (i * (w - pad * 2)) / (points.length - 1);
      const y = h - pad - ((p.dieselCpl - min) / span) * (h - pad * 2);
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <div className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-3">
      <p className="mb-2 text-xs font-semibold text-clox-ink">
        {t('adminRateFloor.fuelHistoryTitle', {
          min: min.toFixed(1),
          max: max.toFixed(1),
          defaultValue: 'Diesel c/L history ({{min}} – {{max}})',
        })}
      </p>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-28 w-full"
        role="img"
        aria-label={t('adminRateFloor.fuelChartAriaLabel', { defaultValue: 'Fuel index chart' })}
      >
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="text-clox-orange"
          points={coords}
        />
      </svg>
    </div>
  );
}

type Tab = 'versions' | 'fuel' | 'holidays' | 'audit' | 'overrides';

export function AdminRateFloorPage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>('versions');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState<string | null>(null);
  const [hourlyDollars, setHourlyDollars] = useState('');
  const [kmDollars, setKmDollars] = useState('');
  const [variableKmDollars, setVariableKmDollars] = useState('');
  const [litresPerKm, setLitresPerKm] = useState('');
  const [basis, setBasis] = useState<'V' | 'W' | 'D'>('V');
  const [editBodyCode, setEditBodyCode] = useState<string | null>(null);
  const [bodyPct, setBodyPct] = useState('');
  const [bodyMinHours, setBodyMinHours] = useState('');
  const [dieselCpl, setDieselCpl] = useState('');
  const [fuelNote, setFuelNote] = useState('');
  const [fuelWeekStart, setFuelWeekStart] = useState('');
  const [overrideJobId, setOverrideJobId] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideExpires, setOverrideExpires] = useState('');
  const [overrideFloorDollars, setOverrideFloorDollars] = useState('');
  const [holidayState, setHolidayState] = useState('NATIONAL');
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [holidayFilter, setHolidayFilter] = useState('');
  const [auditJobId, setAuditJobId] = useState('');
  const [auditResult, setAuditResult] = useState<'' | 'PASS' | 'REJECT' | 'OVERRIDE'>('');
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');
  const [exportingChecks, setExportingChecks] = useState(false);

  const versionsQuery = useQuery({
    queryKey: ['admin', 'rate-floor', 'versions'],
    queryFn: ({ signal }) => listAdminRateFloorVersions({ signal }),
  });

  const detailQuery = useQuery({
    queryKey: ['admin', 'rate-floor', 'version', selectedId],
    queryFn: ({ signal }) => getAdminRateFloorVersion(selectedId!, { signal }),
    enabled: Boolean(selectedId),
  });

  const fuelStatusQuery = useQuery({
    queryKey: ['admin', 'fuel-index', 'status'],
    queryFn: ({ signal }) => getAdminFuelIndexStatus({ signal }),
  });

  const fuelListQuery = useQuery({
    queryKey: ['admin', 'fuel-index', 'list'],
    queryFn: ({ signal }) => listAdminFuelIndexes({ signal }),
    enabled: tab === 'fuel',
  });

  const overridesQuery = useQuery({
    queryKey: ['admin', 'rate-floor', 'overrides'],
    queryFn: ({ signal }) => listAdminRateFloorOverrides({ signal, activeOnly: true }),
    enabled: tab === 'overrides',
  });

  const holidaysQuery = useQuery({
    queryKey: ['admin', 'public-holidays', holidayFilter || 'all'],
    queryFn: ({ signal }) =>
      listAdminPublicHolidays({
        signal,
        state: holidayFilter.trim() || undefined,
      }),
    enabled: tab === 'holidays',
  });

  const checksQuery = useQuery({
    queryKey: ['admin', 'rate-floor', 'checks', auditJobId, auditResult, auditFrom, auditTo],
    queryFn: ({ signal }) =>
      listAdminRateFloorChecks({
        signal,
        jobId: auditJobId.trim() || undefined,
        result: auditResult || undefined,
        from: auditFrom.trim() || undefined,
        to: auditTo.trim() || undefined,
        limit: 100,
      }),
    enabled: tab === 'audit',
  });

  const draftMutation = useMutation({
    mutationFn: () => createAdminRateFloorDraft(),
    onSuccess: async (v) => {
      toast.success(t('adminRateFloor.draftCreated', { defaultValue: 'Draft created' }));
      await qc.invalidateQueries({ queryKey: ['admin', 'rate-floor'] });
      setSelectedId(v.id);
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const submitApprovalMutation = useMutation({
    mutationFn: (id: string) => submitAdminRateFloorApproval(id),
    onSuccess: async () => {
      toast.success(
        t('adminRateFloor.submitted', { defaultValue: 'Submitted for second-admin publish' }),
      );
      await qc.invalidateQueries({ queryKey: ['admin', 'rate-floor'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const withdrawApprovalMutation = useMutation({
    mutationFn: (id: string) => withdrawAdminRateFloorApproval(id),
    onSuccess: async () => {
      toast.success(t('adminRateFloor.withdrawn', { defaultValue: 'Approval withdrawn' }));
      await qc.invalidateQueries({ queryKey: ['admin', 'rate-floor'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => publishAdminRateFloorVersion(id),
    onSuccess: async () => {
      toast.success(t('adminRateFloor.published', { defaultValue: 'Floor version published' }));
      await qc.invalidateQueries({ queryKey: ['admin', 'rate-floor'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const overrideMutation = useMutation({
    mutationFn: createAdminRateFloorOverride,
    onSuccess: async () => {
      toast.success(t('adminRateFloor.overrideCreated', { defaultValue: 'Override created' }));
      setOverrideJobId('');
      setOverrideReason('');
      setOverrideExpires('');
      setOverrideFloorDollars('');
      await qc.invalidateQueries({ queryKey: ['admin', 'rate-floor', 'overrides'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const expireOverrideMutation = useMutation({
    mutationFn: expireAdminRateFloorOverride,
    onSuccess: async () => {
      toast.success(t('adminRateFloor.overrideExpired', { defaultValue: 'Override expired' }));
      await qc.invalidateQueries({ queryKey: ['admin', 'rate-floor', 'overrides'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const patchMutation = useMutation({
    mutationFn: (args: {
      code: string;
      hourlyFloorCents: number;
      kmFloorCents: number;
      variableKmCents: number;
      litresPerKm: number;
      basis: 'V' | 'W' | 'D';
    }) =>
      patchAdminRateFloorLine(selectedId!, args.code, {
        hourlyFloorCents: args.hourlyFloorCents,
        kmFloorCents: args.kmFloorCents,
        variableKmCents: args.variableKmCents,
        litresPerKm: args.litresPerKm,
        basis: args.basis,
      }),
    onSuccess: async () => {
      toast.success(t('adminRateFloor.lineSaved', { defaultValue: 'Floor line saved' }));
      setEditCode(null);
      await qc.invalidateQueries({ queryKey: ['admin', 'rate-floor', 'version', selectedId] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const bodyPatchMutation = useMutation({
    mutationFn: (args: { code: string; loadingPct: number; minHours: number | null }) =>
      patchAdminRateFloorBody(selectedId!, args.code, {
        loadingPct: args.loadingPct,
        minHours: args.minHours,
      }),
    onSuccess: async () => {
      toast.success(t('adminRateFloor.bodySaved', { defaultValue: 'Body loading saved' }));
      setEditBodyCode(null);
      await qc.invalidateQueries({ queryKey: ['admin', 'rate-floor', 'version', selectedId] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const holidayUpsertMutation = useMutation({
    mutationFn: upsertAdminPublicHoliday,
    onSuccess: async () => {
      toast.success(t('adminRateFloor.holidaySaved', { defaultValue: 'Holiday saved' }));
      setHolidayDate('');
      setHolidayName('');
      await qc.invalidateQueries({ queryKey: ['admin', 'public-holidays'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const holidayDeleteMutation = useMutation({
    mutationFn: deleteAdminPublicHoliday,
    onSuccess: async () => {
      toast.success(t('adminRateFloor.holidayDeleted', { defaultValue: 'Holiday deleted' }));
      await qc.invalidateQueries({ queryKey: ['admin', 'public-holidays'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const fuelMutation = useMutation({
    mutationFn: (input: {
      dieselCpl: number;
      note?: string;
      weekStart?: string;
      confirm?: boolean;
    }) => createAdminFuelIndex(input),
    onSuccess: async () => {
      toast.success(t('adminRateFloor.fuelSaved', { defaultValue: 'Fuel index saved' }));
      setDieselCpl('');
      setFuelNote('');
      await qc.invalidateQueries({ queryKey: ['admin', 'fuel-index'] });
    },
  });

  const versions = versionsQuery.data ?? [];

  useEffect(() => {
    if (selectedId || versions.length === 0) return;
    const active = versions.find((v) => v.status === 'PUBLISHED') ?? versions[0];
    if (active) setSelectedId(active.id);
  }, [selectedId, versions]);

  const lines = useMemo(
    () =>
      [...(detailQuery.data?.lines ?? [])].sort((a, b) => {
        const orderA = VEHICLE_CLASS_ORDER[a.vehicleClassCode] ?? 999;
        const orderB = VEHICLE_CLASS_ORDER[b.vehicleClassCode] ?? 999;
        if (orderA !== orderB) return orderA - orderB;
        return a.vehicleClassCode.localeCompare(b.vehicleClassCode);
      }),
    [detailQuery.data?.lines],
  );
  const bodyLoadings = useMemo(
    () => detailQuery.data?.bodyLoadings ?? [],
    [detailQuery.data?.bodyLoadings],
  );
  const overrideRows = useMemo(() => overridesQuery.data ?? [], [overridesQuery.data]);
  const holidayRows = useMemo(() => holidaysQuery.data ?? [], [holidaysQuery.data]);
  const checkRows = useMemo(() => checksQuery.data ?? [], [checksQuery.data]);
  const fuelRows = useMemo(() => fuelListQuery.data ?? [], [fuelListQuery.data]);

  const linesSort = useTableSort(lines, {
    vehicleClass: (r) => formatVehicleClassLabel(r.vehicleClassCode, t),
    hourly: (r) => r.hourlyFloorCents,
    perKm: (r) => r.kmFloorCents,
    varKm: (r) => r.variableKmCents,
    lPerKm: (r) => r.litresPerKm,
    basis: (r) => r.basis,
  });
  const bodySort = useTableSort(bodyLoadings, {
    body: (r) => formatBodyLabel(r.bodyCode, t),
    loadingPct: (r) => r.loadingPct,
    minHours: (r) => r.minHours,
  });
  const overridesSort = useTableSort(overrideRows, {
    jobId: (r) => r.jobId,
    floor: (r) => r.floorExGstCentsOverride,
    expiresAt: (r) => new Date(r.expiresAt).getTime(),
    approver: (r) => r.approvedByAdmin?.email ?? r.approvedByAdminId,
    reason: (r) => r.reason,
  });
  const holidaysSort = useTableSort(holidayRows, {
    date: (r) => holidayDateIso(r.holidayDate),
    state: (r) => r.state,
    name: (r) => r.name,
  });
  const checksSort = useTableSort(checkRows, {
    when: (r) => new Date(r.createdAt).getTime(),
    result: (r) => r.result,
    jobId: (r) => r.jobId,
    floor: (r) => r.floorIncGstCents,
    offered: (r) => r.offeredIncGstCents,
  });
  const fuelSort = useTableSort(fuelRows, {
    week: (r) => r.weekStart,
    diesel: (r) => r.dieselCpl,
    note: (r) => r.note,
    entered: (r) => new Date(r.createdAt).getTime(),
  });
  const isDraft = detailQuery.data?.status === 'DRAFT';
  const pendingApproval = Boolean(detailQuery.data?.approvalSubmittedAt);
  const fuelStatus = fuelStatusQuery.data;

  if (role !== AdminRole.SUPER_ADMIN) {
    return <Navigate to="/" replace />;
  }

  function startEdit(line: RateFloorLineDto) {
    setEditCode(line.vehicleClassCode);
    setHourlyDollars(centsToDollars(line.hourlyFloorCents));
    setKmDollars(centsToDollars(line.kmFloorCents));
    setVariableKmDollars(centsToDollars(line.variableKmCents));
    setLitresPerKm(String(line.litresPerKm));
    setBasis(
      line.basis === 'W' || line.basis === 'D' || line.basis === 'V' ? line.basis : 'V',
    );
  }

  function startBodyEdit(row: RateFloorBodyLoadingDto) {
    setEditBodyCode(row.bodyCode);
    setBodyPct(String(row.loadingPct));
    setBodyMinHours(row.minHours != null ? String(row.minHours) : '');
  }

  async function saveEdit() {
    if (!editCode) return;
    const hourlyFloorCents = dollarsToCents(hourlyDollars);
    const kmFloorCents = dollarsToCents(kmDollars);
    const variableKmCents = dollarsToCentsAllowZero(variableKmDollars);
    const litres = Number(litresPerKm);
    if (
      hourlyFloorCents == null ||
      kmFloorCents == null ||
      variableKmCents == null ||
      !Number.isFinite(litres) ||
      litres < 0
    ) {
      toast.error(
        t('adminRateFloor.invalidCents', {
          defaultValue: 'Enter valid floor A$, variable A$/km, and litres/km',
        }),
      );
      return;
    }
    await patchMutation.mutateAsync({
      code: editCode,
      hourlyFloorCents,
      kmFloorCents,
      variableKmCents,
      litresPerKm: litres,
      basis,
    });
  }

  async function saveBodyEdit() {
    if (!editBodyCode) return;
    const pct = Number(bodyPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 200) {
      toast.error(
        t('adminRateFloor.invalidBodyPct', { defaultValue: 'Loading % must be 0–200' }),
      );
      return;
    }
    const minHoursRaw = bodyMinHours.trim();
    const minHours =
      minHoursRaw === ''
        ? null
        : Number.isFinite(Number(minHoursRaw))
          ? Number(minHoursRaw)
          : NaN;
    if (minHoursRaw !== '' && Number.isNaN(minHours as number)) {
      toast.error(
        t('adminRateFloor.invalidBodyHours', { defaultValue: 'Min hours must be a number' }),
      );
      return;
    }
    await bodyPatchMutation.mutateAsync({
      code: editBodyCode,
      loadingPct: pct,
      minHours: minHours as number | null,
    });
  }

  async function submitFuel(confirmMove = false) {
    const cpl = Number(dieselCpl);
    if (!Number.isFinite(cpl) || cpl < 50 || cpl > 500) {
      toast.error(
        t('adminRateFloor.invalidDiesel', {
          defaultValue: 'Enter diesel as c/L between 50 and 500',
        }),
      );
      return;
    }
    try {
      await fuelMutation.mutateAsync({
        dieselCpl: cpl,
        note: fuelNote.trim() || undefined,
        weekStart: fuelWeekStart.trim() || undefined,
        confirm: confirmMove || undefined,
      });
    } catch (err) {
      if (!confirmMove && fuelConfirmRequired(err)) {
        const ok = await confirm({
          title: t('adminRateFloor.fuelConfirmTitle', {
            defaultValue: 'Large diesel move — confirm?',
          }),
          description: getErrorDetail(err),
          tone: 'default',
        });
        if (ok) await submitFuel(true);
        return;
      }
      toast.error(getErrorDetail(err));
    }
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'versions', label: t('adminRateFloor.tabVersions', { defaultValue: 'Versions' }) },
    { id: 'fuel', label: t('adminRateFloor.tabFuel', { defaultValue: 'Fuel index' }) },
    { id: 'holidays', label: t('adminRateFloor.tabHolidays', { defaultValue: 'Holidays' }) },
    { id: 'audit', label: t('adminRateFloor.tabAudit', { defaultValue: 'Floor audit' }) },
    { id: 'overrides', label: t('adminRateFloor.tabOverrides', { defaultValue: 'Overrides' }) },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-clox-ink">
            {t('adminRateFloor.title', { defaultValue: 'Rate floor versions' })}
          </h1>
          <p className="mt-1 text-sm text-clox-muted">
            {t('adminRateFloor.subtitle', {
              defaultValue:
                'Hard cost-recovery floors (sender-facing). Dual-approve publish: creator submits, second Super publishes.',
            })}
          </p>
        </div>
        {tab === 'versions' ? (
          <Button
            type="button"
            onClick={() => draftMutation.mutate()}
            disabled={draftMutation.isPending}
          >
            {t('adminRateFloor.newDraft', { defaultValue: 'New draft from published' })}
          </Button>
        ) : null}
      </div>

      {fuelStatus?.isStale ? (
        <Notice tone="warn">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t('adminRateFloor.fuelStale', {
                defaultValue:
                  'Diesel index is stale ({{ageDays}} days old; threshold {{staleDays}}). Enter this week’s AIP national average.',
                ageDays: fuelStatus.ageDays ?? '—',
                staleDays: fuelStatus.fuelStaleDays,
              })}
            </span>
            {tab !== 'fuel' ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setTab('fuel')}
              >
                {t('adminRateFloor.updateFuelCta', { defaultValue: 'Update fuel index →' })}
              </Button>
            ) : null}
          </div>
        </Notice>
      ) : null}

      <div className="flex flex-wrap gap-2 border-b border-clox-border pb-2">
        {tabs.map((item) => (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant={tab === item.id ? 'primary' : 'ghost'}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>

      {tab === 'overrides' ? (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-clox-md border border-clox-border bg-clox-surface p-4 sm:grid-cols-2">
            <Field
              label={t('adminRateFloor.overrideJobId', { defaultValue: 'Job ID' })}
              value={overrideJobId}
              onChange={(e) => setOverrideJobId(e.target.value)}
            />
            <div className="space-y-1.5">
              <Field
                type="datetime-local"
                label={t('adminRateFloor.overrideExpires', {
                  defaultValue: 'Expires at (local time)',
                })}
                value={overrideExpires}
                onChange={(e) => setOverrideExpires(e.target.value)}
              />
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setOverrideExpires(
                      toLocalDateTimeInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000)),
                    )
                  }
                >
                  {t('adminRateFloor.plus24h', { defaultValue: '+24h' })}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setOverrideExpires(
                      toLocalDateTimeInputValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
                    )
                  }
                >
                  {t('adminRateFloor.plus7Days', { defaultValue: '+7 days' })}
                </Button>
              </div>
            </div>
            <Field
              type="number"
              step="0.01"
              min={0.01}
              label={t('adminRateFloor.overrideFloor', {
                defaultValue: 'Floor override (ex GST A$)',
              })}
              value={overrideFloorDollars}
              onChange={(e) => setOverrideFloorDollars(e.target.value)}
            />
            <Field
              label={t('adminRateFloor.overrideReason', { defaultValue: 'Reason' })}
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
            />
            <div className="sm:col-span-2">
              <Button
                type="button"
                disabled={overrideMutation.isPending}
                onClick={() => {
                  const cents = dollarsToCents(overrideFloorDollars);
                  const expiresDate = overrideExpires.trim() ? new Date(overrideExpires.trim()) : null;
                  if (
                    !overrideJobId.trim() ||
                    cents == null ||
                    !expiresDate ||
                    Number.isNaN(expiresDate.getTime())
                  ) {
                    toast.error(
                      t('adminRateFloor.overrideInvalid', {
                        defaultValue: 'Job ID, future expiry, and floor A$ required',
                      }),
                    );
                    return;
                  }
                  overrideMutation.mutate({
                    jobId: overrideJobId.trim(),
                    reason: overrideReason.trim() || 'Ops floor override',
                    expiresAt: expiresDate.toISOString(),
                    floorExGstCentsOverride: cents,
                  });
                }}
              >
                {t('adminRateFloor.saveOverride', { defaultValue: 'Create override' })}
              </Button>
            </div>
          </div>
          {overridesQuery.isLoading ? <LoadingBlock /> : null}
          <DataTable
            minWidthClassName="min-w-[44rem]"
            headers={[
              t('adminRateFloor.colJob', { defaultValue: 'Job' }),
              t('adminRateFloor.colFloorExGst', { defaultValue: 'Floor ex GST' }),
              t('adminRateFloor.colExpires', { defaultValue: 'Expires' }),
              t('adminRateFloor.colApprover', { defaultValue: 'Approver' }),
              t('adminRateFloor.colReason', { defaultValue: 'Reason' }),
              '',
            ]}
            headerClassNames={[undefined, 'text-right', undefined, undefined, undefined, 'text-right']}
            sortKeys={['jobId', 'floor', 'expiresAt', 'approver', 'reason', null]}
            sort={overridesSort}
          >
            {overridesSort.sortedRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-xs text-clox-faint">
                  {t('adminRateFloor.noOverrides', { defaultValue: 'No rate-floor overrides found.' })}
                </td>
              </tr>
            ) : overridesSort.sortedRows.map((row) => (
              <tr key={row.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/30">
                <td className="px-4 py-2.5 font-mono text-xs">{row.jobId}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                  ${centsToDollars(row.floorExGstCentsOverride)}
                </td>
                <td className="px-4 py-2.5 text-xs">
                  {new Date(row.expiresAt).toLocaleString()}
                </td>
                <td className="px-4 py-2.5 text-xs text-clox-muted">
                  {row.approvedByAdmin?.email ?? row.approvedByAdminId}
                </td>
                <td className="px-4 py-2.5 text-clox-muted">{row.reason}</td>
                <td className="px-4 py-2.5 text-right">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={expireOverrideMutation.isPending}
                    onClick={() => {
                      void (async () => {
                        const ok = await confirm({
                          title: t('adminRateFloor.confirmExpireTitle', {
                            defaultValue: 'Expire rate-floor override now?',
                          }),
                          description: t('adminRateFloor.confirmExpireBody', {
                            defaultValue:
                              'This immediately ends the active override and restores standard rate-floor enforcement.',
                          }),
                          confirmLabel: t('adminRateFloor.expireNow', {
                            defaultValue: 'Expire now',
                          }),
                          tone: 'destructive',
                        });
                        if (ok) expireOverrideMutation.mutate(row.id);
                      })();
                    }}
                  >
                    {t('adminRateFloor.expireNow', { defaultValue: 'Expire now' })}
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      ) : null}

      {tab === 'holidays' ? (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-clox-md border border-clox-border bg-clox-surface p-4 sm:grid-cols-4">
            <label className="block text-sm">
              <span className="mb-1 block text-clox-muted">
                {t('adminRateFloor.holidayState', { defaultValue: 'State / NATIONAL' })}
              </span>
              <select
                className="clox-field-control w-full"
                value={holidayState}
                onChange={(e) => setHolidayState(e.target.value)}
              >
                {AU_HOLIDAY_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
            <Field
              type="date"
              label={t('adminRateFloor.holidayDate', { defaultValue: 'Date' })}
              value={holidayDate}
              onChange={(e) => setHolidayDate(e.target.value)}
            />
            <Field
              label={t('adminRateFloor.holidayName', { defaultValue: 'Name' })}
              value={holidayName}
              onChange={(e) => setHolidayName(e.target.value)}
              placeholder={t('adminRateFloor.holidayNamePlaceholder', {
                defaultValue: 'e.g. Melbourne Cup Day',
              })}
            />
            <div className="flex items-end">
              <Button
                type="button"
                disabled={holidayUpsertMutation.isPending}
                onClick={() => {
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(holidayDate) || holidayName.trim().length < 2) {
                    toast.error(
                      t('adminRateFloor.holidayInvalid', {
                        defaultValue: 'Date (YYYY-MM-DD) and name required',
                      }),
                    );
                    return;
                  }
                  holidayUpsertMutation.mutate({
                    state: holidayState.trim() || 'NATIONAL',
                    holidayDate,
                    name: holidayName.trim(),
                  });
                }}
              >
                {t('adminRateFloor.saveHoliday', { defaultValue: 'Save holiday' })}
              </Button>
            </div>
          </div>
          <label className="block max-w-xs text-sm">
            <span className="mb-1 block text-clox-muted">
              {t('adminRateFloor.holidayFilter', {
                defaultValue: 'Filter by state (optional)',
              })}
            </span>
            <select
              className="clox-field-control w-full"
              value={holidayFilter}
              onChange={(e) => setHolidayFilter(e.target.value)}
            >
              <option value="">{t('adminRateFloor.allStates', { defaultValue: 'All states' })}</option>
              {AU_HOLIDAY_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>
          {holidaysQuery.isLoading ? <LoadingBlock /> : null}
          <DataTable
            minWidthClassName="min-w-[32rem]"
            headers={[
              t('adminRateFloor.colHolidayDate', { defaultValue: 'Date' }),
              t('adminRateFloor.colHolidayState', { defaultValue: 'State' }),
              t('adminRateFloor.colHolidayName', { defaultValue: 'Name' }),
              '',
            ]}
            headerClassNames={[undefined, undefined, undefined, 'text-right']}
            sortKeys={['date', 'state', 'name', null]}
            sort={holidaysSort}
          >
            {holidaysSort.sortedRows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-xs text-clox-faint">
                  {t('adminRateFloor.noHolidays', { defaultValue: 'No public holidays configured.' })}
                </td>
              </tr>
            ) : holidaysSort.sortedRows.map((row) => (
              <tr key={row.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/30">
                <td className="px-4 py-2.5 font-mono text-xs">
                  {holidayDateIso(row.holidayDate)}
                </td>
                <td className="px-4 py-2.5">{row.state}</td>
                <td className="px-4 py-2.5">{row.name}</td>
                <td className="px-4 py-2.5 text-right">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={holidayDeleteMutation.isPending}
                    onClick={() => {
                      void (async () => {
                        const ok = await confirm({
                          title: t('adminRateFloor.deleteHolidayTitle', {
                            defaultValue: 'Delete public holiday?',
                          }),
                          description: t('adminRateFloor.deleteHolidayBody', {
                            name: row.name,
                            state: row.state,
                            defaultValue:
                              'Remove "{{name}}" ({{state}}) from public holiday rate-floor surcharges?',
                          }),
                          confirmLabel: t('adminRateFloor.deleteHolidayConfirm', {
                            defaultValue: 'Delete',
                          }),
                          tone: 'destructive',
                        });
                        if (ok) holidayDeleteMutation.mutate(row.id);
                      })();
                    }}
                  >
                    {t('adminRateFloor.deleteHoliday', { defaultValue: 'Delete' })}
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      ) : null}

      {tab === 'audit' ? (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-clox-md border border-clox-border bg-clox-surface p-4 sm:grid-cols-4">
            <Field
              label={t('adminRateFloor.auditJobId', { defaultValue: 'Job ID' })}
              value={auditJobId}
              onChange={(e) => setAuditJobId(e.target.value)}
            />
            <label className="block text-sm">
              <span className="mb-1 block text-clox-muted">
                {t('adminRateFloor.auditResult', { defaultValue: 'Result' })}
              </span>
              <select
                className="clox-field-control w-full"
                value={auditResult}
                onChange={(e) =>
                  setAuditResult(e.target.value as '' | 'PASS' | 'REJECT' | 'OVERRIDE')
                }
              >
                <option value="">{t('adminRateFloor.auditResultAll', { defaultValue: 'All' })}</option>
                <option value="PASS">PASS</option>
                <option value="REJECT">REJECT</option>
                <option value="OVERRIDE">OVERRIDE</option>
              </select>
            </label>
            <Field
              type="date"
              label={t('adminRateFloor.auditFrom', { defaultValue: 'From date' })}
              value={auditFrom}
              onChange={(e) => setAuditFrom(e.target.value)}
            />
            <Field
              type="date"
              label={t('adminRateFloor.auditTo', { defaultValue: 'To date' })}
              value={auditTo}
              onChange={(e) => setAuditTo(e.target.value)}
            />
            <div className="sm:col-span-4">
              <Button
                type="button"
                variant="secondary"
                disabled={exportingChecks}
                onClick={() => {
                  void (async () => {
                    setExportingChecks(true);
                    try {
                      await exportAdminRateFloorChecksCsv({
                        jobId: auditJobId.trim() || undefined,
                        result: auditResult || undefined,
                        from: auditFrom.trim() || undefined,
                        to: auditTo.trim() || undefined,
                      });
                      toast.success(
                        t('adminRateFloor.auditExported', { defaultValue: 'CSV downloaded' }),
                      );
                    } catch (err) {
                      toast.error(getErrorDetail(err));
                    } finally {
                      setExportingChecks(false);
                    }
                  })();
                }}
              >
                {exportingChecks
                  ? t('loading')
                  : t('adminRateFloor.exportCsv', { defaultValue: 'Export CSV' })}
              </Button>
            </div>
          </div>
          {checksQuery.isLoading ? <LoadingBlock /> : null}
          <DataTable
            minWidthClassName="min-w-[40rem]"
            headers={[
              t('adminRateFloor.colWhen', { defaultValue: 'When' }),
              t('adminRateFloor.colResult', { defaultValue: 'Result' }),
              t('adminRateFloor.colJob', { defaultValue: 'Job' }),
              t('adminRateFloor.colFloorIncGst', { defaultValue: 'Floor inc GST' }),
              t('adminRateFloor.colOffered', { defaultValue: 'Offered' }),
            ]}
            headerClassNames={[undefined, undefined, undefined, 'text-right', 'text-right']}
            sortKeys={['when', 'result', 'jobId', 'floor', 'offered']}
            sort={checksSort}
          >
            {checksSort.sortedRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-xs text-clox-faint">
                  {t('adminRateFloor.noChecks', { defaultValue: 'No rate-floor check audit rows found.' })}
                </td>
              </tr>
            ) : checksSort.sortedRows.map((row) => (
              <tr key={row.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/30">
                <td className="px-4 py-2.5 text-xs">
                  {new Date(row.createdAt).toLocaleString()}
                </td>
                <td className="px-4 py-2.5">
                  <StatusPill
                    tone={
                      row.result === 'PASS'
                        ? 'ok'
                        : row.result === 'REJECT'
                          ? 'warn'
                          : 'neutral'
                    }
                  >
                    {row.result}
                  </StatusPill>
                </td>
                <td className="px-4 py-2.5 font-mono text-xs">{row.jobId ?? '—'}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                  ${centsToDollars(row.floorIncGstCents)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                  {row.offeredIncGstCents != null
                    ? `A$${centsToDollars(row.offeredIncGstCents)}`
                    : '—'}
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      ) : null}

      {tab === 'fuel' ? (
        <div className="space-y-4">
          {fuelStatusQuery.isLoading ? <LoadingBlock /> : null}
          {fuelStatus?.latest ? (
            <p className="text-sm text-clox-muted">
              {t('adminRateFloor.fuelLatest', {
                dieselCpl: fuelStatus.latest.dieselCpl,
                weekStart: fuelStatus.latest.weekStart,
                defaultValue: 'Latest: {{dieselCpl}} c/L · week of {{weekStart}}',
              })}
              {fuelStatus.ageDays != null
                ? ` · ${t('adminRateFloor.fuelAgeDays', {
                    days: fuelStatus.ageDays,
                    defaultValue: '{{days}}d old',
                  })}`
                : ''}
            </p>
          ) : null}

          <div className="grid gap-3 rounded-clox-md border border-clox-border bg-clox-surface p-4 sm:grid-cols-3">
            <Field
              type="number"
              step="0.1"
              min={50}
              max={500}
              label={t('adminRateFloor.dieselCpl', { defaultValue: 'Diesel c/L (AIP national avg)' })}
              value={dieselCpl}
              onChange={(e) => setDieselCpl(e.target.value)}
              placeholder="211.4"
            />
            <Field
              type="date"
              label={t('adminRateFloor.weekStart', {
                defaultValue: 'Week start (Mon, optional)',
              })}
              value={fuelWeekStart}
              onChange={(e) => setFuelWeekStart(e.target.value)}
            />
            <Field
              label={t('adminRateFloor.fuelNote', { defaultValue: 'Note (optional)' })}
              value={fuelNote}
              onChange={(e) => setFuelNote(e.target.value)}
              placeholder={t('adminRateFloor.fuelNotePlaceholder', {
                defaultValue: 'e.g. AIP Weekly Diesel Report',
              })}
            />
            <div className="sm:col-span-3">
              <Button
                type="button"
                onClick={() => void submitFuel(false)}
                disabled={fuelMutation.isPending}
              >
                {t('adminRateFloor.saveFuel', { defaultValue: 'Save weekly diesel' })}
              </Button>
            </div>
          </div>

          {fuelListQuery.isLoading ? <LoadingBlock /> : null}
          {fuelListQuery.data ? <FuelHistoryChart rows={fuelListQuery.data} /> : null}
          {fuelListQuery.isError ? (
            <Notice tone="error">{getErrorDetail(fuelListQuery.error)}</Notice>
          ) : null}
          <DataTable
            minWidthClassName="min-w-[34rem]"
            headers={[
              t('adminRateFloor.colWeek', { defaultValue: 'Week' }),
              t('adminRateFloor.colDieselCpl', { defaultValue: 'Diesel c/L' }),
              t('adminRateFloor.colNote', { defaultValue: 'Note' }),
              t('adminRateFloor.colEntered', { defaultValue: 'Entered' }),
            ]}
            headerClassNames={[undefined, 'text-right', undefined, undefined]}
            sortKeys={['week', 'diesel', 'note', 'entered']}
            sort={fuelSort}
          >
            {fuelSort.sortedRows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-xs text-clox-faint">
                  {t('adminRateFloor.noFuelEntries', { defaultValue: 'No weekly diesel entries recorded yet.' })}
                </td>
              </tr>
            ) : fuelSort.sortedRows.map((row) => (
              <tr key={row.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/30">
                <td className="px-4 py-2.5 font-mono text-xs">{row.weekStart}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">{row.dieselCpl}</td>
                <td className="px-4 py-2.5 text-clox-muted">{row.note ?? '—'}</td>
                <td className="px-4 py-2.5 text-xs text-clox-muted">
                  {new Date(row.createdAt).toLocaleString()}
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      ) : tab === 'versions' ? (
        <>
          {versionsQuery.isLoading ? <LoadingBlock /> : null}
          {versionsQuery.isError ? (
            <Notice tone="error">{getErrorDetail(versionsQuery.error)}</Notice>
          ) : null}

          {!versionsQuery.isLoading && versions.length === 0 ? (
            <EmptyBlock
              title={t('adminRateFloor.empty', { defaultValue: 'No floor versions yet' })}
              description={t('adminRateFloor.emptyHint', {
                defaultValue: 'Run API seed or create a draft after the first published seed exists.',
              })}
            />
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[280px_1fr] lg:items-start">
            <div className="space-y-2 rounded-clox-md border border-clox-border bg-clox-surface p-3 lg:sticky lg:top-20">
              <div className="flex items-center justify-between px-1 pb-1 text-xs font-semibold uppercase tracking-wider text-clox-muted">
                <span>{t('adminRateFloor.versionsListHeading', { defaultValue: 'Versions' })}</span>
                <span className="font-mono">{versions.length}</span>
              </div>
              {versions.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  className={`flex w-full items-center justify-between gap-2 rounded-clox-sm px-3 py-2 text-left text-sm transition ${
                    selectedId === v.id
                      ? 'bg-clox-surface-alt font-semibold ring-1 ring-clox-border'
                      : 'hover:bg-clox-surface-alt'
                  }`}
                  onClick={() => setSelectedId(v.id)}
                >
                  <span className="truncate">{v.label}</span>
                  <StatusPill
                    tone={
                      v.status === 'PUBLISHED' ? 'ok' : v.status === 'DRAFT' ? 'warn' : 'neutral'
                    }
                  >
                    {v.status}
                  </StatusPill>
                </button>
              ))}
            </div>

            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4">
              {!selectedId ? (
                <p className="text-sm text-clox-muted">
                  {t('adminRateFloor.pickVersion', {
                    defaultValue: 'Select a version to view lines.',
                  })}
                </p>
              ) : detailQuery.isLoading ? (
                <LoadingBlock />
              ) : detailQuery.data ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-lg font-semibold text-clox-ink">
                          {detailQuery.data.label}
                        </h2>
                        <StatusPill
                          tone={
                            detailQuery.data.status === 'PUBLISHED'
                              ? 'ok'
                              : detailQuery.data.status === 'DRAFT'
                                ? 'warn'
                                : 'neutral'
                          }
                        >
                          {detailQuery.data.status}
                        </StatusPill>
                      </div>

                      <div className="flex flex-wrap gap-2 text-xs">
                        <span className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/60 px-2.5 py-1 text-clox-ink">
                          <span className="text-clox-muted">
                            {t('adminRateFloor.minEngagementLabel', {
                              defaultValue: 'Min engagement:',
                            })}
                          </span>{' '}
                          <strong className="font-mono">{detailQuery.data.minHours}h</strong>
                        </span>
                        <span className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/60 px-2.5 py-1 text-clox-ink">
                          <span className="text-clox-muted">
                            {t('adminRateFloor.minKmChargeLabel', {
                              defaultValue: 'Min km charge:',
                            })}
                          </span>{' '}
                          <strong className="font-mono">{detailQuery.data.minKmChargeKm} km</strong>
                        </span>
                        <span className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/60 px-2.5 py-1 text-clox-ink">
                          <span className="text-clox-muted">
                            {t('adminRateFloor.refDieselLabel', { defaultValue: 'Ref diesel:' })}
                          </span>{' '}
                          <strong className="font-mono">{detailQuery.data.referenceDieselCpl} c/L</strong>
                        </span>
                        <span className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/60 px-2.5 py-1 text-clox-ink">
                          <span className="text-clox-muted">
                            {t('adminRateFloor.awardLabourLabel', { defaultValue: 'Award labour:' })}
                          </span>{' '}
                          <strong className="font-mono">
                            ${(detailQuery.data.labourRateHrCents / 100).toFixed(2)}/hr
                          </strong>
                        </span>
                      </div>

                      {detailQuery.data.labourMultipliers?.length ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="text-clox-muted font-medium">
                            {t('adminRateFloor.labourMultipliersLabel', {
                              defaultValue: 'Labour multipliers:',
                            })}
                          </span>
                          {detailQuery.data.labourMultipliers.map((m) => (
                            <span
                              key={m.id}
                              className="rounded-full border border-clox-border-soft bg-clox-surface-alt px-2 py-0.5 font-mono text-[11px] text-clox-ink"
                            >
                              {formatLabourPeriodLabel(m.periodCode, t)} ×{m.multiplier}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    {isDraft ? (
                      <div className="flex flex-wrap gap-2">
                        {pendingApproval ? (
                          <>
                            <StatusPill tone="warn">
                              {t('adminRateFloor.pendingApproval', {
                                defaultValue: 'Pending second Super',
                              })}
                            </StatusPill>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                withdrawApprovalMutation.mutate(detailQuery.data!.id)
                              }
                              disabled={withdrawApprovalMutation.isPending}
                            >
                              {t('adminRateFloor.withdraw', { defaultValue: 'Withdraw' })}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={async () => {
                                const ok = await confirm({
                                  title: t('adminRateFloor.publishConfirmTitle', {
                                    defaultValue: 'Approve & publish?',
                                  }),
                                  description: t('adminRateFloor.publishConfirmBody', {
                                    defaultValue:
                                      'Must be a different Super than the creator. Previous PUBLISHED version will be retired.',
                                  }),
                                  tone: 'default',
                                });
                                if (ok) publishMutation.mutate(detailQuery.data!.id);
                              }}
                              disabled={publishMutation.isPending}
                            >
                              {t('adminRateFloor.approvePublish', {
                                defaultValue: 'Approve & publish',
                              })}
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => submitApprovalMutation.mutate(detailQuery.data!.id)}
                            disabled={submitApprovalMutation.isPending}
                          >
                            {t('adminRateFloor.submitApproval', {
                              defaultValue: 'Submit for approval',
                            })}
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-clox-ink">
                        {t('adminRateFloor.vehicleFloorsTitle', {
                          defaultValue: 'Vehicle class floors (AUD, ex GST)',
                        })}
                      </h3>
                      <p className="text-[11px] text-clox-muted">
                        <strong className="text-clox-ink">
                          {t('adminRateFloor.basisLegendLabel', { defaultValue: 'Basis:' })}
                        </strong>{' '}
                        {t('adminRateFloor.basisLegendItems', {
                          defaultValue: 'V = VIC schedule · W = WA guideline · D = Derived',
                        })}
                      </p>
                    </div>
                    <DataTable
                      minWidthClassName="min-w-[44rem]"
                      headers={[
                        t('adminRateFloor.colVehicleClass', { defaultValue: 'Vehicle class' }),
                        t('adminRateFloor.colHourlyExGst', { defaultValue: 'Hourly (ex GST)' }),
                        t('adminRateFloor.colPerKmExGst', { defaultValue: 'Per-km (ex GST)' }),
                        t('adminRateFloor.colVarPerKm', { defaultValue: 'Var A$/km' }),
                        t('adminRateFloor.colLitresPerKm', { defaultValue: 'L/km' }),
                        t('adminRateFloor.colBasis', { defaultValue: 'Basis' }),
                        '',
                      ]}
                      headerClassNames={[
                        undefined,
                        'text-right',
                        'text-right',
                        'text-right',
                        'text-right',
                        'text-center',
                        'text-right',
                      ]}
                      sortKeys={['vehicleClass', 'hourly', 'perKm', 'varKm', 'lPerKm', 'basis', null]}
                      sort={linesSort}
                    >
                      {linesSort.sortedRows.map((line) => (
                        <tr
                          key={line.id}
                          className="border-t border-clox-border-soft hover:bg-clox-surface-alt/30"
                        >
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-clox-ink">
                              {formatVehicleClassLabel(line.vehicleClassCode, t)}
                            </div>
                            <div className="font-mono text-[11px] text-clox-muted">
                              {line.vehicleClassCode}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {editCode === line.vehicleClassCode ? (
                              <Field
                                label=""
                                value={hourlyDollars}
                                onChange={(e) => setHourlyDollars(e.target.value)}
                              />
                            ) : (
                              `A$${centsToDollars(line.hourlyFloorCents)}`
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {editCode === line.vehicleClassCode ? (
                              <Field
                                label=""
                                value={kmDollars}
                                onChange={(e) => setKmDollars(e.target.value)}
                              />
                            ) : (
                              `A$${centsToDollars(line.kmFloorCents)}`
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {editCode === line.vehicleClassCode ? (
                              <Field
                                label=""
                                value={variableKmDollars}
                                onChange={(e) => setVariableKmDollars(e.target.value)}
                              />
                            ) : (
                              `A$${centsToDollars(line.variableKmCents)}`
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {editCode === line.vehicleClassCode ? (
                              <Field
                                label=""
                                value={litresPerKm}
                                onChange={(e) => setLitresPerKm(e.target.value)}
                              />
                            ) : (
                              line.litresPerKm.toFixed(3)
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            {editCode === line.vehicleClassCode ? (
                              <select
                                className="clox-field-control"
                                value={basis}
                                onChange={(e) =>
                                  setBasis(e.target.value as 'V' | 'W' | 'D')
                                }
                              >
                                <option value="V">
                                  {t('adminRateFloor.basisOptionV', {
                                    defaultValue: 'V — VIC schedule',
                                  })}
                                </option>
                                <option value="W">
                                  {t('adminRateFloor.basisOptionW', {
                                    defaultValue: 'W — WA guideline',
                                  })}
                                </option>
                                <option value="D">
                                  {t('adminRateFloor.basisOptionD', { defaultValue: 'D — Derived' })}
                                </option>
                              </select>
                            ) : (
                              <span
                                title={formatBasisDescription(line.basis, t)}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-clox-border bg-clox-surface-alt font-mono text-xs font-semibold text-clox-ink"
                              >
                                {line.basis}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {isDraft && !pendingApproval ? (
                              editCode === line.vehicleClassCode ? (
                                <div className="flex justify-end gap-2">
                                  <Button type="button" size="sm" onClick={() => void saveEdit()}>
                                    {t('adminRateFloor.save', { defaultValue: 'Save' })}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setEditCode(null)}
                                  >
                                    {t('adminRateFloor.cancel', { defaultValue: 'Cancel' })}
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => startEdit(line)}
                                >
                                  {t('adminRateFloor.edit', { defaultValue: 'Edit' })}
                                </Button>
                              )
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>

                  <div>
                    <h3 className="mb-2 font-display text-sm font-semibold text-clox-ink">
                      {t('adminRateFloor.bodyTitle', {
                        defaultValue: 'Body loadings',
                      })}
                    </h3>
                    <DataTable
                      minWidthClassName="min-w-[28rem]"
                      headers={[
                        t('adminRateFloor.colBodyType', { defaultValue: 'Body type' }),
                        t('adminRateFloor.colLoadingPct', { defaultValue: 'Loading %' }),
                        t('adminRateFloor.colMinHours', { defaultValue: 'Min hours' }),
                        '',
                      ]}
                      headerClassNames={[undefined, 'text-right', 'text-right', 'text-right']}
                      sortKeys={['body', 'loadingPct', 'minHours', null]}
                      sort={bodySort}
                    >
                      {bodySort.sortedRows.map((row) => (
                        <tr
                          key={row.id}
                          className="border-t border-clox-border-soft hover:bg-clox-surface-alt/30"
                        >
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-clox-ink">
                              {formatBodyLabel(row.bodyCode, t)}
                            </div>
                            <div className="font-mono text-[11px] text-clox-muted">
                              {row.bodyCode}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {editBodyCode === row.bodyCode ? (
                              <Field
                                label=""
                                value={bodyPct}
                                onChange={(e) => setBodyPct(e.target.value)}
                              />
                            ) : (
                              `${row.loadingPct}%`
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {editBodyCode === row.bodyCode ? (
                              <Field
                                label=""
                                value={bodyMinHours}
                                onChange={(e) => setBodyMinHours(e.target.value)}
                                placeholder={t('adminRateFloor.bodyMinHoursPlaceholder', {
                                  defaultValue: 'blank = none',
                                })}
                              />
                            ) : (
                              row.minHours != null ? `${row.minHours}h` : '—'
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {isDraft && !pendingApproval ? (
                              editBodyCode === row.bodyCode ? (
                                <div className="flex justify-end gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => void saveBodyEdit()}
                                  >
                                    {t('adminRateFloor.save', { defaultValue: 'Save' })}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setEditBodyCode(null)}
                                  >
                                    {t('adminRateFloor.cancel', { defaultValue: 'Cancel' })}
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => startBodyEdit(row)}
                                >
                                  {t('adminRateFloor.edit', { defaultValue: 'Edit' })}
                                </Button>
                              )
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
