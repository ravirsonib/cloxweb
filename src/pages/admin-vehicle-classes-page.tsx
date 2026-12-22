import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import {
  createAdminVehicleClass,
  deleteAdminVehicleClass,
  getErrorDetail,
  listAdminVehicleClasses,
  updateAdminVehicleClass,
} from '@/lib/api';
import {
  Button,
  ChoiceCheck,
  DataTable,
  Field,
  Modal,
  Notice,
  Select,
  StatusPill,
  useConfirm,
  useTableSort,
  useToast,
} from '@/components/ui';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import { LICENCE_CLASSES } from '@/lib/validation';
import { AdminRole, type VehicleClassDto } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

type ModalMode = 'CREATE' | 'EDIT' | null;

interface FormData {
  code: string;
  name: string;
  rank: number;
  maxChargeableWeightKg: number;
  maxLengthCm: number;
  maxWidthCm: number;
  maxHeightCm: number;
  minLicenceClass: string;
  suggestedGvmKg: number;
  suggestedTareKg: number;
  isActive: boolean;
  /** Dollars AUD (converted to cents on save). */
  perKmRateDollars: string;
  hourlyRateDollars: string;
  perKmMinBaseDollars: string;
  hourlyMinBaseDollars: string;
  perKmGuidanceMinDollars: string;
  perKmGuidanceMaxDollars: string;
  hourlyGuidanceMinDollars: string;
  hourlyGuidanceMaxDollars: string;
  /** Optional per-class waiting/detention overrides (blank = use global Platform Settings). */
  freeWaitPickupMinutes: string;
  freeWaitDropMinutes: string;
  waitingRateDollarsPerMin: string;
}

const INITIAL_FORM: FormData = {
  code: '',
  name: '',
  rank: 1,
  maxChargeableWeightKg: 1000,
  maxLengthCm: 240,
  maxWidthCm: 180,
  maxHeightCm: 150,
  minLicenceClass: 'C',
  suggestedGvmKg: 3500,
  suggestedTareKg: 2000,
  isActive: true,
  perKmRateDollars: '2.50',
  hourlyRateDollars: '85.00',
  perKmMinBaseDollars: '50.00',
  hourlyMinBaseDollars: '340.00',
  perKmGuidanceMinDollars: '2.00',
  perKmGuidanceMaxDollars: '3.00',
  hourlyGuidanceMinDollars: '70.00',
  hourlyGuidanceMaxDollars: '100.00',
  freeWaitPickupMinutes: '',
  freeWaitDropMinutes: '',
  waitingRateDollarsPerMin: '',
};

function centsToDollars(cents: number | null | undefined, fallback: string): string {
  if (cents == null || !Number.isFinite(cents)) return fallback;
  return (cents / 100).toFixed(2);
}

function dollarsToCents(value: string): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function optionalPositiveInt(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.round(n);
}

function optionalNonNegativeCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function formRatesToApi(form: FormData) {
  return {
    perKmRateCents: dollarsToCents(form.perKmRateDollars),
    hourlyRateCents: dollarsToCents(form.hourlyRateDollars),
    perKmMinBaseCents: dollarsToCents(form.perKmMinBaseDollars),
    hourlyMinBaseCents: dollarsToCents(form.hourlyMinBaseDollars),
    perKmGuidanceMinCents: dollarsToCents(form.perKmGuidanceMinDollars),
    perKmGuidanceMaxCents: dollarsToCents(form.perKmGuidanceMaxDollars),
    hourlyGuidanceMinCents: dollarsToCents(form.hourlyGuidanceMinDollars),
    hourlyGuidanceMaxCents: dollarsToCents(form.hourlyGuidanceMaxDollars),
    freeWaitPickupMinutes: optionalPositiveInt(form.freeWaitPickupMinutes),
    freeWaitDropMinutes: optionalPositiveInt(form.freeWaitDropMinutes),
    waitingCentsPerMinuteIncGst: optionalNonNegativeCents(form.waitingRateDollarsPerMin),
  };
}

export function AdminVehicleClassesPage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [selectedClass, setSelectedClass] = useState<VehicleClassDto | null>(null);
  const [formValues, setFormValues] = useState<FormData>(INITIAL_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin', 'vehicle-classes'],
    queryFn: ({ signal }) => listAdminVehicleClasses({ signal }),
    enabled: role === AdminRole.SUPER_ADMIN,
  });

  const createMutation = useMutation({
    mutationFn: (data: Parameters<typeof createAdminVehicleClass>[0]) =>
      createAdminVehicleClass(data),
    onSuccess: async () => {
      toast.success(t('adminVehicleClasses.createSuccess', { defaultValue: 'Vehicle class created successfully' }));
      setModalMode(null);
      await qc.invalidateQueries({ queryKey: ['admin', 'vehicle-classes'] });
      await qc.invalidateQueries({ queryKey: ['jobs', 'meta', 'vehicle-classes'] });
    },
    onError: (err) => setFormError(getErrorDetail(err)),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: Parameters<typeof updateAdminVehicleClass>[1];
    }) => updateAdminVehicleClass(id, data),
    onSuccess: async () => {
      toast.success(t('adminVehicleClasses.updateSuccess', { defaultValue: 'Vehicle class updated successfully' }));
      setModalMode(null);
      await qc.invalidateQueries({ queryKey: ['admin', 'vehicle-classes'] });
      await qc.invalidateQueries({ queryKey: ['jobs', 'meta', 'vehicle-classes'] });
    },
    onError: (err) => setFormError(getErrorDetail(err)),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateAdminVehicleClass(id, { isActive }),
    onSuccess: async (_, vars) => {
      toast.success(
        vars.isActive
          ? t('adminVehicleClasses.activated', { defaultValue: 'Vehicle class activated' })
          : t('adminVehicleClasses.deactivated', { defaultValue: 'Vehicle class deactivated' }),
      );
      await qc.invalidateQueries({ queryKey: ['admin', 'vehicle-classes'] });
      await qc.invalidateQueries({ queryKey: ['jobs', 'meta', 'vehicle-classes'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAdminVehicleClass(id),
    onSuccess: async () => {
      toast.success(t('adminVehicleClasses.deleteSuccess', { defaultValue: 'Vehicle class deleted' }));
      await qc.invalidateQueries({ queryKey: ['admin', 'vehicle-classes'] });
      await qc.invalidateQueries({ queryKey: ['jobs', 'meta', 'vehicle-classes'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const classes = query.data ?? [];
  const classesSort = useTableSort(classes, {
    rank: (c) => c.rank,
    code: (c) => c.code,
    name: (c) => c.name,
    payload: (c) => c.maxChargeableWeightKg,
    cargoBay: (c) => c.maxLengthCm * c.maxWidthCm * c.maxHeightCm,
    licence: (c) => c.minLicenceClass,
    rates: (c) => c.perKmRateCents ?? c.hourlyRateCents,
    gvm: (c) => c.suggestedGvmKg,
    status: (c) => (c.isActive ? 'Active' : 'Inactive'),
  });

  if (role !== AdminRole.SUPER_ADMIN) return <Navigate to="/" replace />;
  if (query.isLoading) return <LoadingBlock label={t('loading', { defaultValue: 'Loading vehicle classes…' })} />;

  const activeCount = classes.filter((c) => c.isActive).length;

  const openCreateModal = () => {
    const nextRank = classes.length > 0 ? Math.max(...classes.map((c) => c.rank)) + 1 : 1;
    setFormValues({
      ...INITIAL_FORM,
      rank: nextRank,
    });
    setSelectedClass(null);
    setFormError(null);
    setModalMode('CREATE');
  };

  const openEditModal = (item: VehicleClassDto) => {
    setSelectedClass(item);
    setFormValues({
      code: item.code,
      name: item.name,
      rank: item.rank,
      maxChargeableWeightKg: item.maxChargeableWeightKg,
      maxLengthCm: item.maxLengthCm,
      maxWidthCm: item.maxWidthCm,
      maxHeightCm: item.maxHeightCm,
      minLicenceClass: item.minLicenceClass,
      suggestedGvmKg: item.suggestedGvmKg,
      suggestedTareKg: item.suggestedTareKg,
      isActive: item.isActive,
      perKmRateDollars: centsToDollars(item.perKmRateCents, INITIAL_FORM.perKmRateDollars),
      hourlyRateDollars: centsToDollars(item.hourlyRateCents, INITIAL_FORM.hourlyRateDollars),
      perKmMinBaseDollars: centsToDollars(item.perKmMinBaseCents, INITIAL_FORM.perKmMinBaseDollars),
      hourlyMinBaseDollars: centsToDollars(
        item.hourlyMinBaseCents,
        INITIAL_FORM.hourlyMinBaseDollars,
      ),
      perKmGuidanceMinDollars: centsToDollars(
        item.perKmGuidanceMinCents,
        INITIAL_FORM.perKmGuidanceMinDollars,
      ),
      perKmGuidanceMaxDollars: centsToDollars(
        item.perKmGuidanceMaxCents,
        INITIAL_FORM.perKmGuidanceMaxDollars,
      ),
      hourlyGuidanceMinDollars: centsToDollars(
        item.hourlyGuidanceMinCents,
        INITIAL_FORM.hourlyGuidanceMinDollars,
      ),
      hourlyGuidanceMaxDollars: centsToDollars(
        item.hourlyGuidanceMaxCents,
        INITIAL_FORM.hourlyGuidanceMaxDollars,
      ),
      freeWaitPickupMinutes:
        item.freeWaitPickupMinutes != null ? String(item.freeWaitPickupMinutes) : '',
      freeWaitDropMinutes:
        item.freeWaitDropMinutes != null ? String(item.freeWaitDropMinutes) : '',
      waitingRateDollarsPerMin:
        item.waitingCentsPerMinuteIncGst != null
          ? (item.waitingCentsPerMinuteIncGst / 100).toFixed(2)
          : '',
    });
    setFormError(null);
    setModalMode('EDIT');
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formValues.name.trim()) {
      setFormError(t('adminVehicleClasses.errNameRequired', { defaultValue: 'Display name is required.' }));
      return;
    }

    const validateWaitMinutes = (raw: string, label: string): string | null => {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      const n = Number(trimmed);
      if (!Number.isInteger(n) || n < 1 || n > 240) {
        return `${label} must be a whole number between 1 and 240 minutes (or leave blank for global default).`;
      }
      return null;
    };
    const pickupWaitErr = validateWaitMinutes(
      formValues.freeWaitPickupMinutes,
      'Free wait at pickup',
    );
    if (pickupWaitErr) {
      setFormError(pickupWaitErr);
      return;
    }
    const dropWaitErr = validateWaitMinutes(
      formValues.freeWaitDropMinutes,
      'Free wait at drop-off',
    );
    if (dropWaitErr) {
      setFormError(dropWaitErr);
      return;
    }
    if (formValues.waitingRateDollarsPerMin.trim()) {
      const rate = Number(formValues.waitingRateDollarsPerMin.trim());
      if (!Number.isFinite(rate) || rate < 0 || rate > 500) {
        setFormError(
          'Waiting rate must be between A$0.00 and A$500.00 per minute (or leave blank for global default).',
        );
        return;
      }
    }

    if (modalMode === 'CREATE') {
      const codeClean = formValues.code.trim().toUpperCase();
      if (!codeClean) {
        setFormError(t('adminVehicleClasses.errCodeRequired', { defaultValue: 'Class code is required.' }));
        return;
      }
      if (!/^[A-Z0-9_]+$/.test(codeClean)) {
        setFormError(
          t('adminVehicleClasses.errCodeFormat', {
            defaultValue: 'Code must contain only uppercase letters, numbers, and underscores.',
          }),
        );
        return;
      }
      const ok = await confirm({
        title: t('adminVehicleClasses.confirmCreateTitle', { defaultValue: 'Create New Vehicle Class?' }),
        description: t('adminVehicleClasses.confirmCreateDesc', {
          defaultValue: 'This will add the new vehicle class to the marketplace sizing hierarchy.',
        }),
        confirmLabel: t('save', { defaultValue: 'Save Vehicle Class' }),
        cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
        tone: 'default',
      });
      if (!ok) return;

      createMutation.mutate({
        code: codeClean,
        name: formValues.name,
        rank: Number(formValues.rank),
        maxChargeableWeightKg: Number(formValues.maxChargeableWeightKg),
        maxLengthCm: Number(formValues.maxLengthCm),
        maxWidthCm: Number(formValues.maxWidthCm),
        maxHeightCm: Number(formValues.maxHeightCm),
        minLicenceClass: formValues.minLicenceClass,
        suggestedGvmKg: Number(formValues.suggestedGvmKg),
        suggestedTareKg: Number(formValues.suggestedTareKg),
        isActive: formValues.isActive,
        ...formRatesToApi(formValues),
      });
    } else if (modalMode === 'EDIT' && selectedClass) {
      const ok = await confirm({
        title: t('adminVehicleClasses.confirmEditTitle', {
          code: selectedClass.code,
          defaultValue: `Save Changes to Vehicle Class "${selectedClass.code}"?`,
        }),
        description: t('adminVehicleClasses.confirmEditDesc', {
          defaultValue: 'Updates to dimensions, payload, and rank will immediately affect auto-suggestion for new jobs.',
        }),
        confirmLabel: t('save', { defaultValue: 'Save Vehicle Class' }),
        cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
        tone: 'default',
      });
      if (!ok) return;

      updateMutation.mutate({
        id: selectedClass.id,
        data: {
          name: formValues.name,
          rank: Number(formValues.rank),
          maxChargeableWeightKg: Number(formValues.maxChargeableWeightKg),
          maxLengthCm: Number(formValues.maxLengthCm),
          maxWidthCm: Number(formValues.maxWidthCm),
          maxHeightCm: Number(formValues.maxHeightCm),
          minLicenceClass: formValues.minLicenceClass,
          suggestedGvmKg: Number(formValues.suggestedGvmKg),
          suggestedTareKg: Number(formValues.suggestedTareKg),
          isActive: formValues.isActive,
          ...formRatesToApi(formValues),
        },
      });
    }
  };

  const handleToggleActive = async (item: VehicleClassDto) => {
    const actionLabel = item.isActive
      ? t('adminVehicleClasses.deactivate', { defaultValue: 'Deactivate' })
      : t('adminVehicleClasses.activate', { defaultValue: 'Activate' });
    const ok = await confirm({
      title: item.isActive
        ? t('adminVehicleClasses.confirmDeactivateTitle', {
            code: item.code,
            name: item.name,
            defaultValue: `Deactivate Vehicle Class "${item.name}" (${item.code})?`,
          })
        : t('adminVehicleClasses.confirmActivateTitle', {
            code: item.code,
            name: item.name,
            defaultValue: `Activate Vehicle Class "${item.name}" (${item.code})?`,
          }),
      description: item.isActive
        ? t('adminVehicleClasses.confirmDeactivateDesc', {
            defaultValue:
              'Deactivating this vehicle class will hide it from sender load auto-suggestion and prevent carriers from selecting it for new fleet vehicles.',
          })
        : t('adminVehicleClasses.confirmActivateDesc', {
            defaultValue:
              'Activating this vehicle class will make it immediately available for sender auto-suggestion and carrier fleet registration.',
          }),
      confirmLabel: actionLabel,
      cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
      tone: item.isActive ? 'destructive' : 'default',
    });
    if (!ok) return;
    toggleActiveMutation.mutate({
      id: item.id,
      isActive: !item.isActive,
    });
  };

  const handleDelete = async (item: VehicleClassDto) => {
    const ok = await confirm({
      title: t('adminVehicleClasses.deleteConfirmTitle', {
        code: item.code,
        defaultValue: `Delete Vehicle Class "${item.code}"?`,
      }),
      description: t('adminVehicleClasses.deleteConfirmBody', {
        defaultValue:
          'If this vehicle class is referenced by existing vehicles or jobs, deletion will be blocked and you can deactivate it instead.',
      }),
      confirmLabel: t('delete', { defaultValue: 'Delete' }),
      cancelLabel: t('cancel', { defaultValue: 'Cancel' }),
      tone: 'destructive',
    });
    if (!ok) return;
    deleteMutation.mutate(item.id);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink">
            {t('adminVehicleClasses.title', { defaultValue: 'Vehicle Classes' })}
          </h1>
          <p className="mt-1 text-sm text-clox-mute">
            {t('adminVehicleClasses.subtitle', {
              defaultValue:
                'Manage vehicle hierarchy, cargo envelopes, licence classes, and per-class freight rates (A$/km · A$/hr). Sender estimates and bid floors use these rates.',
            })}
          </p>
        </div>
        <Button type="button" onClick={openCreateModal}>
          + {t('adminVehicleClasses.addBtn', { defaultValue: 'Add Vehicle Class' })}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-4 rounded-clox-md border border-clox-border bg-clox-surface p-4 text-sm">
        <div>
          <span className="text-clox-mute">{t('adminVehicleClasses.totalConfigured', { defaultValue: 'Total Configured:' })}</span>{' '}
          <span className="font-semibold text-clox-ink">{classes.length}</span>
        </div>
        <div className="h-4 w-px bg-clox-border" />
        <div>
          <span className="text-clox-mute">{t('adminVehicleClasses.activeInMarketplace', { defaultValue: 'Active in Marketplace:' })}</span>{' '}
          <span className="font-semibold text-[var(--status-ok)]">{activeCount}</span>
        </div>
        <div className="h-4 w-px bg-clox-border" />
        <div className="text-xs text-clox-faint">
          {t('adminVehicleClasses.hierarchyRuleHint', {
            defaultValue:
              'Auto-suggestion evaluates active classes in order of Rank: selects the lowest rank where cargo weight and dimensions (L×W×H) both fit.',
          })}
        </div>
      </div>

      {query.isError ? (
        <Notice tone="error">
          {getErrorDetail(query.error)}
        </Notice>
      ) : null}

      {classes.length === 0 ? (
        <EmptyBlock
          title={t('adminVehicleClasses.emptyTitle', { defaultValue: 'No vehicle classes configured' })}
          description={t('adminVehicleClasses.emptyDesc', {
            defaultValue: 'Add a new vehicle class or wait for automatic initialization.',
          })}
        />
      ) : (
        <DataTable
          minWidthClassName="min-w-[60rem]"
          headers={[
            t('adminVehicleClasses.thRank', { defaultValue: 'Rank' }),
            t('adminVehicleClasses.thCode', { defaultValue: 'Code' }),
            t('adminVehicleClasses.thName', { defaultValue: 'Display Name' }),
            t('adminVehicleClasses.thPayload', { defaultValue: 'Max Payload' }),
            t('adminVehicleClasses.thCargoBay', { defaultValue: 'Cargo Bay (L × W × H)' }),
            t('adminVehicleClasses.thLicence', { defaultValue: 'Min Licence' }),
            t('adminVehicleClasses.thRates', { defaultValue: 'A$/km · A$/hr' }),
            t('adminVehicleClasses.thGvmTare', { defaultValue: 'Suggested GVM / Tare' }),
            t('adminVehicleClasses.thStatus', { defaultValue: 'Status' }),
            t('adminVehicleClasses.thActions', { defaultValue: 'Actions' }),
          ]}
          headerClassNames={[
            undefined,
            undefined,
            undefined,
            'text-right',
            undefined,
            undefined,
            'text-right',
            'text-right',
            undefined,
            'text-right',
          ]}
          sortKeys={[
            'rank',
            'code',
            'name',
            'payload',
            'cargoBay',
            'licence',
            'rates',
            'gvm',
            'status',
            null,
          ]}
          sort={classesSort}
        >
          {classesSort.sortedRows.map((cls) => (
            <tr key={cls.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/50 transition-colors">
              <td className="px-4 py-3 font-semibold text-clox-ink">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-clox-surface-alt text-xs font-bold text-clox-mute">
                  #{cls.rank}
                </span>
              </td>
              <td className="px-4 py-3 font-mono font-bold text-clox-ink">
                {cls.code}
              </td>
              <td className="px-4 py-3 font-medium text-clox-ink">
                {cls.name}
              </td>
              <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-ink">
                {cls.maxChargeableWeightKg.toLocaleString()} kg
              </td>
              <td className="px-4 py-3 text-clox-ink whitespace-nowrap">
                {cls.maxLengthCm} × {cls.maxWidthCm} × {cls.maxHeightCm} cm
              </td>
              <td className="px-4 py-3">
                <span className="inline-flex items-center rounded border border-clox-border bg-clox-surface-alt px-2 py-0.5 text-xs font-bold text-clox-ink">
                  {cls.minLicenceClass}
                </span>
              </td>
              <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-clox-ink whitespace-nowrap">
                <div>
                  {cls.perKmRateCents != null
                    ? `A$${(cls.perKmRateCents / 100).toFixed(2)}`
                    : '—'}{' '}
                  ·{' '}
                  {cls.hourlyRateCents != null
                    ? `A$${(cls.hourlyRateCents / 100).toFixed(2)}`
                    : '—'}
                </div>
                {(cls.freeWaitPickupMinutes != null ||
                  cls.freeWaitDropMinutes != null ||
                  cls.waitingCentsPerMinuteIncGst != null) && (
                  <div className="mt-0.5 text-[11px] font-sans text-clox-mute">
                    Wait:{' '}
                    {cls.freeWaitPickupMinutes != null ? `${cls.freeWaitPickupMinutes}m` : 'Global'}
                    {' / '}
                    {cls.freeWaitDropMinutes != null ? `${cls.freeWaitDropMinutes}m` : 'Global'}
                    {cls.waitingCentsPerMinuteIncGst != null
                      ? ` · A$${(cls.waitingCentsPerMinuteIncGst / 100).toFixed(2)}/m`
                      : ''}
                  </div>
                )}
              </td>
              <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-clox-mute">
                {cls.suggestedGvmKg.toLocaleString()} / {cls.suggestedTareKg.toLocaleString()} kg
              </td>
              <td className="px-4 py-3">
                <StatusPill tone={cls.isActive ? 'ok' : 'neutral'}>
                  {cls.isActive
                    ? t('adminVehicleClasses.statusActive', { defaultValue: 'Active' })
                    : t('adminVehicleClasses.statusInactive', { defaultValue: 'Inactive' })}
                </StatusPill>
              </td>
              <td className="px-4 py-3 text-right">
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-xs"
                    onClick={() => openEditModal(cls)}
                  >
                    {t('edit', { defaultValue: 'Edit' })}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-xs"
                    onClick={() => handleToggleActive(cls)}
                  >
                    {cls.isActive
                      ? t('adminVehicleClasses.deactivate', { defaultValue: 'Deactivate' })
                      : t('adminVehicleClasses.activate', { defaultValue: 'Activate' })}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-xs text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                    onClick={() => handleDelete(cls)}
                  >
                    {t('delete', { defaultValue: 'Delete' })}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      )}

      <Modal
        open={Boolean(modalMode)}
        onClose={() => setModalMode(null)}
        busy={createMutation.isPending || updateMutation.isPending}
        size="xl"
        title={
          modalMode === 'CREATE'
            ? t('adminVehicleClasses.createTitle', { defaultValue: 'Add New Vehicle Class' })
            : t('adminVehicleClasses.editTitle', {
                code: selectedClass?.code,
                defaultValue: `Edit Vehicle Class: ${selectedClass?.code}`,
              })
        }
        description={t('adminVehicleClasses.modalSubtitle', {
          defaultValue: 'Configure load thresholds and dimension limits for auto-suggestion.',
        })}
      >
        {formError ? (
          <Notice tone="error" className="mb-4">
            {formError}
          </Notice>
        ) : null}

        <form onSubmit={handleFormSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label={t('adminVehicleClasses.codeLabel', { defaultValue: 'Class Code' })}
                  hint={
                    modalMode === 'CREATE'
                      ? t('adminVehicleClasses.codeHintCreate', {
                          defaultValue: 'Unique uppercase identifier (e.g. RIGID_8T)',
                        })
                      : t('adminVehicleClasses.codeHintEdit', {
                          defaultValue: 'Code cannot be changed once created',
                        })
                  }
                  value={formValues.code}
                  disabled={modalMode === 'EDIT'}
                  required
                  onChange={(e) =>
                    setFormValues((prev) => ({
                      ...prev,
                      code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''),
                    }))
                  }
                />
                <Field
                  label={t('adminVehicleClasses.nameLabel', { defaultValue: 'Display Name' })}
                  hint={t('adminVehicleClasses.nameHint', {
                    defaultValue: 'Human-readable label (e.g. Rigid 8T (up to 8t))',
                  })}
                  value={formValues.name}
                  required
                  onChange={(e) =>
                    setFormValues((prev) => ({
                      ...prev,
                      name: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field
                  type="number"
                  label={t('adminVehicleClasses.rankLabel', { defaultValue: 'Rank Hierarchy' })}
                  hint={t('adminVehicleClasses.rankHint', {
                    defaultValue: '1 = smallest (e.g. Ute); larger can take smaller jobs',
                  })}
                  value={formValues.rank}
                  required
                  min={1}
                  step={1}
                  onChange={(e) =>
                    setFormValues((prev) => ({
                      ...prev,
                      rank: Number.parseInt(e.target.value, 10) || 1,
                    }))
                  }
                />
                <Field
                  type="number"
                  label={t('adminVehicleClasses.maxWeightLabel', { defaultValue: 'Max Payload (kg)' })}
                  hint={t('adminVehicleClasses.maxWeightHint', { defaultValue: 'Max chargeable weight' })}
                  value={formValues.maxChargeableWeightKg}
                  required
                  min={1}
                  onChange={(e) =>
                    setFormValues((prev) => ({
                      ...prev,
                      maxChargeableWeightKg: Number.parseFloat(e.target.value) || 0,
                    }))
                  }
                />
                <Select
                  label={t('adminVehicleClasses.minLicenceLabel', { defaultValue: 'Min Licence' })}
                  hint={t('adminVehicleClasses.minLicenceHint', { defaultValue: 'Required driver licence' })}
                  value={formValues.minLicenceClass}
                  onChange={(e) =>
                    setFormValues((prev) => ({
                      ...prev,
                      minLicenceClass: e.target.value,
                    }))
                  }
                >
                  {LICENCE_CLASSES.map((lic: string) => (
                    <option key={lic} value={lic}>
                      {lic}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-3">
                <p className="text-xs font-bold text-clox-ink">
                  {t('adminVehicleClasses.cargoBayTitle', { defaultValue: 'Cargo Bay Dimensions (cm)' })}
                </p>
                <p className="text-[11px] text-clox-mute">
                  {t('adminVehicleClasses.cargoBayDesc', {
                    defaultValue:
                      'Used by auto-suggestion so large/bulky items trigger a vehicle class with sufficient cargo envelope.',
                  })}
                </p>
                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field
                    type="number"
                    label={t('adminVehicleClasses.lengthLabel', { defaultValue: 'Max Length (cm)' })}
                    value={formValues.maxLengthCm}
                    required
                    min={1}
                    onChange={(e) =>
                      setFormValues((prev) => ({
                        ...prev,
                        maxLengthCm: Number.parseFloat(e.target.value) || 0,
                      }))
                    }
                  />
                  <Field
                    type="number"
                    label={t('adminVehicleClasses.widthLabel', { defaultValue: 'Max Width (cm)' })}
                    value={formValues.maxWidthCm}
                    required
                    min={1}
                    onChange={(e) =>
                      setFormValues((prev) => ({
                        ...prev,
                        maxWidthCm: Number.parseFloat(e.target.value) || 0,
                      }))
                    }
                  />
                  <Field
                    type="number"
                    label={t('adminVehicleClasses.heightLabel', { defaultValue: 'Max Height (cm)' })}
                    value={formValues.maxHeightCm}
                    required
                    min={1}
                    onChange={(e) =>
                      setFormValues((prev) => ({
                        ...prev,
                        maxHeightCm: Number.parseFloat(e.target.value) || 0,
                      }))
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  type="number"
                  label={t('adminVehicleClasses.gvmLabel', { defaultValue: 'Suggested GVM (kg)' })}
                  hint={t('adminVehicleClasses.gvmHint', {
                    defaultValue: 'Default GVM when carrier selects this class',
                  })}
                  value={formValues.suggestedGvmKg}
                  required
                  min={1}
                  onChange={(e) =>
                    setFormValues((prev) => ({
                      ...prev,
                      suggestedGvmKg: Number.parseInt(e.target.value, 10) || 0,
                    }))
                  }
                />
                <Field
                  type="number"
                  label={t('adminVehicleClasses.tareLabel', { defaultValue: 'Suggested Tare (kg)' })}
                  hint={t('adminVehicleClasses.tareHint', {
                    defaultValue: 'Default Tare when carrier selects this class',
                  })}
                  value={formValues.suggestedTareKg}
                  required
                  min={1}
                  onChange={(e) =>
                    setFormValues((prev) => ({
                      ...prev,
                      suggestedTareKg: Number.parseInt(e.target.value, 10) || 0,
                    }))
                  }
                />
              </div>

              <div className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-3 space-y-3">
                <div>
                  <p className="text-xs font-bold text-clox-ink">
                    {t('adminVehicleClasses.freightRatesTitle', {
                      defaultValue: 'Freight rates (AUD, ex-GST guidance → Ops quote)',
                    })}
                  </p>
                  <p className="text-[11px] text-clox-mute">
                    {t('adminVehicleClasses.freightRatesHint', {
                      defaultValue:
                        'Active rates drive job estimates and bid floors for this class. Guidance min/max are shown to senders as a range.',
                    })}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field
                    label={t('adminVehicleClasses.perKmRateLabel', { defaultValue: 'A$ / km (Ops rate)' })}
                    value={formValues.perKmRateDollars}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, perKmRateDollars: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.hourlyRateLabel', { defaultValue: 'A$ / hr (Ops rate)' })}
                    value={formValues.hourlyRateDollars}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, hourlyRateDollars: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.perKmMinLabel', { defaultValue: 'PER_KM trip min (A$)' })}
                    value={formValues.perKmMinBaseDollars}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, perKmMinBaseDollars: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.hourlyMinLabel', { defaultValue: 'HOURLY trip min (A$)' })}
                    value={formValues.hourlyMinBaseDollars}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, hourlyMinBaseDollars: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.perKmGuideMinLabel', { defaultValue: 'PER_KM guidance min (A$)' })}
                    value={formValues.perKmGuidanceMinDollars}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, perKmGuidanceMinDollars: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.perKmGuideMaxLabel', { defaultValue: 'PER_KM guidance max (A$)' })}
                    value={formValues.perKmGuidanceMaxDollars}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, perKmGuidanceMaxDollars: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.hourlyGuideMinLabel', { defaultValue: 'HOURLY guidance min (A$)' })}
                    value={formValues.hourlyGuidanceMinDollars}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, hourlyGuidanceMinDollars: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.hourlyGuideMaxLabel', { defaultValue: 'HOURLY guidance max (A$)' })}
                    value={formValues.hourlyGuidanceMaxDollars}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, hourlyGuidanceMaxDollars: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="rounded-clox-md border border-clox-border bg-clox-surface-alt/50 p-4 space-y-3">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-clox-ink">
                    {t('adminVehicleClasses.waitingOverridesTitle', {
                      defaultValue: 'Waiting & Detention Overrides (Optional)',
                    })}
                  </h4>
                  <p className="mt-0.5 text-[11px] text-clox-mute">
                    {t('adminVehicleClasses.waitingOverridesHint', {
                      defaultValue:
                        'Leave blank to use global Platform Settings defaults (e.g. 30 min pickup, 60 min drop-off, A$1.00/min). Override for heavy classes like Semi or B-Double.',
                    })}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field
                    label={t('adminVehicleClasses.freeWaitPickupLabel', {
                      defaultValue: 'Free pickup (mins)',
                    })}
                    placeholder="Global default"
                    value={formValues.freeWaitPickupMinutes}
                    inputMode="numeric"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, freeWaitPickupMinutes: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.freeWaitDropLabel', {
                      defaultValue: 'Free drop-off (mins)',
                    })}
                    placeholder="Global default"
                    value={formValues.freeWaitDropMinutes}
                    inputMode="numeric"
                    onChange={(e) =>
                      setFormValues((prev) => ({ ...prev, freeWaitDropMinutes: e.target.value }))
                    }
                  />
                  <Field
                    label={t('adminVehicleClasses.waitingRateLabel', {
                      defaultValue: 'Waiting rate (A$/min inc GST)',
                    })}
                    placeholder="Global default"
                    hint={
                      formValues.waitingRateDollarsPerMin.trim()
                        ? `A$${(Math.max(0, Number(formValues.waitingRateDollarsPerMin) || 0) * 60).toFixed(2)}/hr inc GST`
                        : undefined
                    }
                    value={formValues.waitingRateDollarsPerMin}
                    inputMode="decimal"
                    onChange={(e) =>
                      setFormValues((prev) => ({
                        ...prev,
                        waitingRateDollarsPerMin: e.target.value,
                      }))
                    }
                  />
                </div>
              </div>

              <ChoiceCheck
                checked={formValues.isActive}
                onChange={(e) =>
                  setFormValues((prev) => ({
                    ...prev,
                    isActive: e.target.checked,
                  }))
                }
              >
                {t('adminVehicleClasses.activeCheckLabel', {
                  defaultValue: 'Active (Available for sender auto-suggestion and carrier fleet registration)',
                })}
              </ChoiceCheck>

              <div className="mt-6 flex justify-end gap-3 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setModalMode(null)}
                >
                  {t('cancel', { defaultValue: 'Cancel' })}
                </Button>
                <Button
                  type="submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                >
                  {createMutation.isPending || updateMutation.isPending
                    ? t('saving', { defaultValue: 'Saving…' })
                    : t('save', { defaultValue: 'Save Vehicle Class' })}
                </Button>
              </div>
            </form>
      </Modal>
    </div>
  );
}
