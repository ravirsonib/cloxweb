import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Fuel, Receipt } from 'lucide-react';
import {
  addVehicleCostEntry,
  addVehicleFuelLog,
  getErrorDetail,
  type VehicleCostEntryInput,
} from '@/lib/api';
import { Button, Field, Notice, Select, useToast } from '@/components/ui';
import { cn } from '@/lib/cn';

export type FleetCostModalVehicle = {
  id: string;
  registration: string | null;
  label: string | null;
};

type Props = {
  vehicle: FleetCostModalVehicle | null;
  initialTab?: 'fuel' | 'cost';
  onClose: () => void;
};

const COST_KINDS: ReadonlyArray<VehicleCostEntryInput['kind']> = [
  'WAGE',
  'TOLL',
  'MAINTENANCE',
  'FUEL',
  'OTHER',
];

function todayDateInput(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateInputToIso(dateStr: string): string | undefined {
  if (!dateStr.trim()) return undefined;
  const parsed = new Date(`${dateStr}T12:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function FleetLogCostModal({ vehicle, initialTab = 'fuel', onClose }: Props) {
  const { t } = useTranslation('common');
  const toast = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'fuel' | 'cost'>(initialTab);
  const [liters, setLiters] = useState('');
  const [fuelAmountAud, setFuelAmountAud] = useState('');
  const [odometerKm, setOdometerKm] = useState('');
  const [costKind, setCostKind] = useState<VehicleCostEntryInput['kind']>('WAGE');
  const [costAmountAud, setCostAmountAud] = useState('');
  const [loggedDate, setLoggedDate] = useState(todayDateInput);
  const [notes, setNotes] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!vehicle) return;
    setTab(initialTab);
    setLiters('');
    setFuelAmountAud('');
    setOdometerKm('');
    setCostKind('WAGE');
    setCostAmountAud('');
    setLoggedDate(todayDateInput());
    setNotes('');
    setValidationError(null);
  }, [vehicle, initialTab]);

  const fuelMutation = useMutation({
    mutationFn: () => {
      if (!vehicle) throw new Error('No vehicle selected');
      const litersNum = Number(liters);
      const amountNum = Number(fuelAmountAud);
      const odoNum = odometerKm.trim() ? Number(odometerKm) : undefined;
      return addVehicleFuelLog(vehicle.id, {
        liters: litersNum,
        amountAud: amountNum,
        odometerKm: odoNum,
        notes: notes.trim() || undefined,
        loggedAt: dateInputToIso(loggedDate),
      });
    },
    onSuccess: async () => {
      toast.success(
        t('fleetPlus.fuelLogSaved', { defaultValue: 'Fuel log recorded.' }),
      );
      await queryClient.invalidateQueries({ queryKey: ['carrier', 'fleet', 'analytics'] });
      await queryClient.invalidateQueries({ queryKey: ['carrier', 'vehicles'] });
      onClose();
    },
  });

  const costMutation = useMutation({
    mutationFn: () => {
      if (!vehicle) throw new Error('No vehicle selected');
      return addVehicleCostEntry(vehicle.id, {
        kind: costKind,
        amountAud: Number(costAmountAud),
        notes: notes.trim() || undefined,
        loggedAt: dateInputToIso(loggedDate),
      });
    },
    onSuccess: async () => {
      toast.success(
        t('fleetPlus.costEntrySaved', { defaultValue: 'Cost entry recorded.' }),
      );
      await queryClient.invalidateQueries({ queryKey: ['carrier', 'fleet', 'analytics'] });
      await queryClient.invalidateQueries({ queryKey: ['carrier', 'vehicles'] });
      onClose();
    },
  });

  if (!vehicle) return null;

  const isPending = fuelMutation.isPending || costMutation.isPending;
  const rego = vehicle.registration ?? vehicle.label ?? '';

  function handleSubmit() {
    setValidationError(null);
    if (tab === 'fuel') {
      const litersNum = Number(liters);
      const amountNum = Number(fuelAmountAud);
      if (!Number.isFinite(litersNum) || litersNum <= 0 || litersNum > 10_000) {
        setValidationError(
          t('fleetPlus.litersRequired', { defaultValue: 'Enter valid fuel litres (> 0).' }),
        );
        return;
      }
      if (!Number.isFinite(amountNum) || amountNum < 0 || amountNum > 100_000) {
        setValidationError(
          t('fleetPlus.amountAudRequired', { defaultValue: 'Enter a valid AUD amount.' }),
        );
        return;
      }
      if (odometerKm.trim()) {
        const odoNum = Number(odometerKm);
        if (!Number.isInteger(odoNum) || odoNum < 0) {
          setValidationError(
            t('fleetPlus.odometerKmRequired', {
              defaultValue: 'Enter a valid odometer reading (km).',
            }),
          );
          return;
        }
      }
      fuelMutation.mutate();
      return;
    }

    const amountNum = Number(costAmountAud);
    if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 1_000_000) {
      setValidationError(
        t('fleetPlus.amountAudRequired', { defaultValue: 'Enter a valid AUD amount.' }),
      );
      return;
    }
    costMutation.mutate();
  }

  const apiError =
    tab === 'fuel'
      ? fuelMutation.isError
        ? getErrorDetail(fuelMutation.error)
        : null
      : costMutation.isError
        ? getErrorDetail(costMutation.error)
        : null;

  return (
    <div
      className="clox-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isPending) {
          onClose();
        }
      }}
    >
      <div className="clox-dialog" role="dialog" aria-modal="true">
        <h2 className="font-display text-lg font-semibold text-clox-ink">
          {t('fleetPlus.logCostModalTitle', {
            rego,
            defaultValue: `Log fuel & cost — ${rego}`,
          })}
        </h2>
        <p className="mt-1 text-xs text-clox-mute">
          {t('fleetPlus.logCostModalHint', {
            defaultValue:
              'Logged fuel and operating costs feed directly into Fleet+ Analytics profit and loss.',
          })}
        </p>

        <div className="mt-4 inline-flex rounded-clox-sm border border-clox-border bg-clox-surface-alt p-1">
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              setTab('fuel');
              setValidationError(null);
            }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-xs font-semibold transition',
              tab === 'fuel'
                ? 'bg-clox-navy-ink text-white shadow-sm'
                : 'text-clox-mute hover:text-clox-ink',
            )}
          >
            <Fuel className="h-3.5 w-3.5" aria-hidden />
            {t('fleetPlus.tabFuelLog', { defaultValue: 'Fuel log' })}
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              setTab('cost');
              setValidationError(null);
            }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-xs font-semibold transition',
              tab === 'cost'
                ? 'bg-clox-navy-ink text-white shadow-sm'
                : 'text-clox-mute hover:text-clox-ink',
            )}
          >
            <Receipt className="h-3.5 w-3.5" aria-hidden />
            {t('fleetPlus.tabCostEntry', { defaultValue: 'Operating cost' })}
          </button>
        </div>

        {tab === 'fuel' ? (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                type="number"
                step="0.1"
                min={0.1}
                required
                label={t('fleetPlus.litersLabel', { defaultValue: 'Litres' })}
                value={liters}
                onChange={(e) => setLiters(e.target.value)}
                placeholder="e.g. 120"
              />
              <Field
                type="number"
                step="0.01"
                min={0}
                required
                label={t('fleetPlus.amountAudLabel', { defaultValue: 'Amount (AUD)' })}
                value={fuelAmountAud}
                onChange={(e) => setFuelAmountAud(e.target.value)}
                placeholder="e.g. 245.50"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                type="number"
                step="1"
                min={0}
                label={t('fleetPlus.odometerOptionalLabel', {
                  defaultValue: 'Odometer (km, optional)',
                })}
                value={odometerKm}
                onChange={(e) => setOdometerKm(e.target.value)}
                placeholder="e.g. 184500"
              />
              <Field
                type="date"
                label={t('fleetPlus.loggedDateLabel', { defaultValue: 'Date' })}
                value={loggedDate}
                onChange={(e) => setLoggedDate(e.target.value)}
              />
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <Select
              label={t('fleetPlus.costKindLabel', { defaultValue: 'Cost category' })}
              required
              value={costKind}
              onChange={(e) => setCostKind(e.target.value as VehicleCostEntryInput['kind'])}
            >
              {COST_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`fleetPlus.costKinds.${kind}`, {
                    defaultValue:
                      kind === 'WAGE'
                        ? 'Driver wages'
                        : kind === 'TOLL'
                          ? 'Tolls'
                          : kind === 'MAINTENANCE'
                            ? 'Maintenance / repairs'
                            : kind === 'FUEL'
                              ? 'Fuel'
                              : 'Other operating cost',
                  })}
                </option>
              ))}
            </Select>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                type="number"
                step="0.01"
                min={0.01}
                required
                label={t('fleetPlus.amountAudLabel', { defaultValue: 'Amount (AUD)' })}
                value={costAmountAud}
                onChange={(e) => setCostAmountAud(e.target.value)}
                placeholder="e.g. 320.00"
              />
              <Field
                type="date"
                label={t('fleetPlus.loggedDateLabel', { defaultValue: 'Date' })}
                value={loggedDate}
                onChange={(e) => setLoggedDate(e.target.value)}
              />
            </div>
          </div>
        )}

        <label className="mt-3 block">
          <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
            {t('fleetPlus.notesLabel', { defaultValue: 'Notes (optional)' })}
          </span>
          <textarea
            className="clox-field-control min-h-[3.5rem]"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('fleetPlus.costNotesPlaceholder', {
              defaultValue: 'e.g. CityLink toll, BP diesel fill, driver shift',
            })}
            maxLength={2000}
          />
        </label>

        {validationError || apiError ? (
          <Notice tone="error" className="mt-3">
            {validationError ?? apiError}
          </Notice>
        ) : null}

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={isPending} onClick={onClose}>
            {t('confirm.cancel')}
          </Button>
          <Button type="button" variant="cta" disabled={isPending} onClick={handleSubmit}>
            {isPending
              ? t('loading')
              : tab === 'fuel'
                ? t('fleetPlus.saveFuelLogCta', { defaultValue: 'Save fuel log' })
                : t('fleetPlus.saveCostEntryCta', { defaultValue: 'Save cost entry' })}
          </Button>
        </div>
      </div>
    </div>
  );
}
